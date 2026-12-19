import http from "node:http";
import https from "node:https";
import dns from "node:dns/promises";
import ip from "ipaddr.js";
import { parse } from "parse5";
import { hash } from "./core.js";
const deny = () => {
  throw Object.assign(new Error("Target outside permitted scope"), {
    code: "POLICY",
  });
};
export function target(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    deny();
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash ||
    url.href.includes("?") ||
    url.href.includes("#")
  )
    deny();
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (
    !host ||
    host.endsWith(".local") ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal")
  )
    deny();
  if (ip.isValid(host)) publicIP(host);
  else if (!host.includes(".")) deny();
  return url;
}
function publicIP(addr) {
  const a = ip.process(addr);
  if (
    a.range() !== "unicast" ||
    (a.kind() === "ipv6" && !a.match(ip.parse("2000::"), 3))
  )
    deny();
}
export async function pin(url, resolve = dns.lookup) {
  const records = await resolve(url.hostname.replace(/^\[|\]$/g, ""), {
    all: true,
    verbatim: false,
  });
  if (!records.length) deny();
  for (const entry of records) publicIP(entry.address);
  return records[0];
}
export async function request(url, signal) {
  const addr = await pin(url);
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const req = (url.protocol === "https:" ? https : http).get(
      {
        hostname: addr.address,
        family: addr.family,
        path: url.pathname,
        agent: false,
        signal,
        ...(ip.isValid(host) ? {} : { servername: host }),
        headers: {
          Host: url.host,
          "user-agent": "REXAURA-WebScope/0.1",
          "accept-encoding": "identity",
        },
      },
      (res) => {
        const cert = res.socket.getPeerCertificate?.();
        const chunks = [];
        let n = 0;
        const fail = () =>
          res.destroy(Object.assign(new Error("Limit"), { code: "LIMIT" }));
        res.on("error", reject);
        if (
          res.headers["content-encoding"] &&
          res.headers["content-encoding"] !== "identity"
        )
          return fail();
        res.on("data", (buf) => {
          n += buf.length;
          if (n > 524288) return fail();
          chunks.push(buf);
        });
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
            expiry: cert?.valid_to ? new Date(cert.valid_to) : null,
          }),
        );
      },
    );
    req.on("error", reject);
  });
}
export function assertion(m, body) {
  if (m.contains && !body.includes(m.contains)) return "Text mismatch";
  if (m.jsonPath) {
    try {
      let v = JSON.parse(body);
      for (const k of m.jsonPath.split(".")) {
        if (!v || typeof v !== "object" || !Object.hasOwn(v, k))
          return "Missing JSON field";
        v = v[k];
      }
      if (typeof v === "object" || String(v) !== m.equals)
        return "JSON mismatch";
    } catch {
      return "Invalid JSON";
    }
  }
}
export async function probe(m, transport = request) {
  const start = Date.now();
  const r = { outcome: "Unknown", status: null, reason: "Probe error" };
  const controller = new AbortController();
  let timer;
  try {
    let url = target(m.url);
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject({ code: "TIMEOUT" });
        controller.abort();
      }, m.timeout * 1000);
    });
    for (let hop = 0; hop <= 3; hop++) {
      const { status, body, headers, expiry } = await Promise.race([
        transport(url, controller.signal),
        deadline,
      ]);
      if (hop === 0) r.expiry = expiry || null;
      if (
        [301, 302, 303, 307, 308].includes(status) &&
        headers.location &&
        status !== m.expected
      ) {
        if (hop === 3) deny();
        const next = target(new URL(headers.location, url).href);
        if (url.protocol === "https:" && next.protocol !== "https:") deny();
        url = next;
        continue;
      }
      r.status = status;
      const reason =
        status !== m.expected ? "HTTP " + status : assertion(m, body);
      r.reason = reason || "Matched";
      r.outcome = reason ? "Fail" : "Pass";
      if (!reason && m.kind === "Website") {
        r.missing = [
          "content-security-policy",
          "x-content-type-options",
          "referrer-policy",
          ...(url.protocol === "https:" ? ["strict-transport-security"] : []),
        ].filter((k) => !headers[k]);
        if (headers["content-type"]?.includes("text/html")) {
          const seo = { title: false, description: false, heading: false },
            text = [];
          const stack = [parse(body)];
          while (stack.length) {
            const node = stack.pop();
            if (
              ["script", "style", "noscript", "template"].includes(node.tagName)
            )
              continue;
            if (node.tagName === "title")
              seo.title = !!node.childNodes?.some((n) => n.value?.trim());
            if (node.tagName === "h1") seo.heading = true;
            if (
              node.tagName === "meta" &&
              node.attrs.some(
                (a) =>
                  a.name === "name" && a.value.toLowerCase() === "description",
              ) &&
              node.attrs.some((a) => a.name === "content" && a.value.trim())
            )
              seo.description = true;
            if (
              node.nodeName === "#text" &&
              m.watchChanges &&
              node.parentNode?.tagName !== "title"
            )
              text.push(node.value);
            if (node.childNodes)
              for (let j = node.childNodes.length - 1; j >= 0; j--)
                stack.push(node.childNodes[j]);
          }
          r.seo = seo;
          if (m.watchChanges)
            r.digest = hash(text.join(" ").replace(/\s+/g, " ").trim());
        }
      }
      break;
    }
  } catch (e) {
    const known = {
      TIMEOUT: "Timeout",
      ETIMEDOUT: "Timeout",
      ENOTFOUND: "DNS failure",
      ECONNREFUSED: "Connection refused",
      ECONNRESET: "Connection reset",
      CERT_HAS_EXPIRED: "Expired certificate",
      ERR_TLS_CERT_ALTNAME_INVALID: "Certificate mismatch",
      DEPTH_ZERO_SELF_SIGNED_CERT: "Untrusted certificate",
      UNABLE_TO_VERIFY_LEAF_SIGNATURE: "Unverified certificate",
    };
    if (Object.hasOwn(known, e.code)) {
      r.outcome = "Fail";
      r.reason = known[e.code];
    } else if (e.code === "POLICY") r.reason = "Restricted target or redirect";
    else if (e.code === "LIMIT") r.reason = "Response limit or encoding";
  } finally {
    clearTimeout(timer);
  }
  return { ...r, at: new Date(), ms: Date.now() - start };
}

import test from "node:test";
import assert from "node:assert/strict";
import {
  state,
  initial,
  config,
  scope,
  pct,
  encode,
  matches,
} from "../server/core.js";
import { probe, pin, target, assertion } from "../server/probe.js";
const m = {
  ...initial(),
  ...config.parse({ name: "Hello", url: "https://example.com" }),
};
const r = (outcome, more = {}) => ({ at: new Date(), outcome, ...more });
const res = (status, body = "", headers = {}) => ({ status, body, headers });
test("one active incident, stable through repeated errors and partial recovery", () => {
  let cur = m,
    log = [];
  for (const o of [
    "Fail",
    "Fail",
    "Fail",
    "Fail",
    "Pass",
    "Fail",
    "Pass",
    "Pass",
  ]) {
    const s = state(cur, r(o));
    cur = { ...cur, ...s.update };
    log.push(...s.events);
  }
  assert.deepEqual(
    log.map((x) => x.type),
    ["Outage confirmed", "Recovered"],
  );
  assert.equal(cur.health, "Healthy");
  assert.equal(log[0].incident, log[1].incident);
});
test("maintenance suppresses changes to incidents", () => {
  const s = state(
    { ...m, incident: "x", passes: 2 },
    r("Pass", { maintenance: true }),
  );
  assert.equal(s.update.incident, "x");
  assert.equal(s.events.length, 0);
});
test("unknown never promotes a check to healthy", () => {
  assert.equal(state(m, r("Unknown")).update.health, "Unknown");
  assert.equal(pct(0, 0), null);
});
test("invalid interval rejected", () =>
  assert.throws(() => config.parse({ name: "a", url: m.url, interval: 0 })));
test("private, metadata and non-web destinations rejected", () => {
  for (const s of [
    "file:///etc/hosts",
    "http://localhost",
    "http://10.0.0.1",
    "https://127.1",
    "https://[::1]",
    "https://[::ffff:7f00:1]",
    "http://0x7f000001",
    "http://169.254.169.254",
    "http://[fe80::2]",
    "http://user:pw@example.org",
    "https://a.test:8443",
    "https://a.test?secret=123",
    "http://192.168.1.1",
    "http://100.64.0.1",
  ])
    assert.throws(() => target(s), s);
});
test("reject mixed DNS answers", async () => {
  await assert.rejects(
    pin(target(m.url), async () => [
      { address: "8.8.8.8" },
      { address: "10.0.0.1" },
    ]),
  );
});
test("pin the validated public address", async () =>
  assert.equal(
    (await pin(target(m.url), async () => [{ address: "8.8.8.8" }])).address,
    "8.8.8.8",
  ));
test("redirect back into private space never requested", async () => {
  let calls = 0;
  const p = await probe(m, async () => {
    calls++;
    return res(302, "", { location: "http://127.0.0.1/" });
  });
  assert.equal(calls, 1);
  assert.equal(p.outcome, "Unknown");
});
test("public HTTPS redirect cannot downgrade", async () =>
  assert.equal(
    (
      await probe(m, async () =>
        res(301, "", { location: "http://example.com" }),
      )
    ).outcome,
    "Unknown",
  ));
test("DNS and HTTP failures have separate outcomes", async () => {
  assert.equal(
    (
      await probe(m, async () => {
        throw { code: "ENOTFOUND" };
      })
    ).reason,
    "DNS failure",
  );
  assert.equal((await probe(m, async () => res(503))).reason, "HTTP 503");
});
test("timeout bounds the whole exchange", async () =>
  assert.equal(
    (await probe({ ...m, timeout: 0.02 }, () => new Promise(() => {}))).reason,
    "Timeout",
  ));
test("assertion validation", () => {
  const x = { jsonPath: "a.b", equals: "ok" };
  assert.equal(assertion(x, '{"a":{"b":"ok"}}'), undefined);
  assert.equal(assertion(x, "{}"), "Missing JSON field");
  assert.equal(assertion(x, "<html>"), "Invalid JSON");
  assert.equal(
    assertion({ ...x, jsonPath: "toString" }, "{}"),
    "Missing JSON field",
  );
});
test("no response content in metadata", async () => {
  const p = await probe({ ...m, watchChanges: true }, async () =>
    res(200, "<title>secret</title><h1>secret</h1>", {
      "content-type": "text/html",
    }),
  );
  assert(p.seo.heading);
  assert(p.digest);
  assert(!JSON.stringify(p).includes("secret"));
});
test("expiry alert fires only upon entering warning window", () => {
  const val = r("Pass", { expiry: new Date(Date.now() + 1000) });
  const s = state(m, val);
  assert.equal(s.events.length, 1);
  assert.equal(state({ ...m, ...s.update }, val).events.length, 0);
});
test("page changes require a baseline", () => {
  assert(
    !state({ ...m, watchChanges: true }, r("Pass", { digest: "abc" })).events
      .length,
  );
  assert.equal(
    state(
      { ...m, watchChanges: true, digest: "abc" },
      r("Pass", { digest: "def" }),
    ).events.length,
    1,
  );
});
test("scope requires client id for client role", () =>
  assert.deepEqual(scope({ org: "1", clientId: "2", role: "Client" }), {
    org: "1",
    clientId: "2",
  }));
test("password verifiers reject wrong password", async () => {
  const h = await encode("test-password-123");
  assert(await matches("test-password-123", h));
  assert(!(await matches("unknown-password", h)));
});

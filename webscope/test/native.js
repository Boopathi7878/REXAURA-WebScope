import test from "node:test";
import http from "node:http";
import dns from "node:dns/promises";
import assert from "node:assert/strict";
import { probe } from "../server/probe.js";
test("native HTTP path connects to pinned IP, checks Host, enforces response size and rejects redirected private DNS", async (t) => {
  const s = http.createServer((req, res) => {
    assert.equal(req.headers.host, "public.example.test");
    if (req.url === "/redirect") {
      res.writeHead(302, { location: "http://private.example.test/" });
      res.end();
      return;
    }
    if (req.url === "/big") {
      res.end("x".repeat(600000));
      return;
    }
    res.end("healthy");
  });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  t.after(() => s.close());
  t.mock.method(dns, "lookup", async (host) => [
    {
      address: host === "private.example.test" ? "192.168.2.4" : "8.8.8.8",
      family: 4,
    },
  ]);
  const get = http.get;
  let calls = 0;
  t.mock.method(http, "get", (options, cb) => {
    assert.equal(options.hostname, "8.8.8.8");
    calls++;
    return get(
      { ...options, hostname: "127.0.0.1", port: s.address().port },
      cb,
    );
  });
  const p = (path) =>
    probe({
      url: "http://public.example.test/" + path,
      timeout: 2,
      expected: 200,
      contains: "healthy",
    });
  assert.equal((await p("")).outcome, "Pass");
  assert.equal((await p("redirect")).outcome, "Unknown");
  assert.equal((await p("big")).outcome, "Unknown");
  assert.equal(calls, 3);
});

import https from "node:https";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

test("native TLS path validates server name and captures certificate expiry", async (t) => {
  if (spawnSync("openssl", ["version"]).status !== 0)
    return t.skip("Local OpenSSL CLI unavailable");
  const dir = mkdtempSync(join(tmpdir(), "webscope-tls-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const keyfile = join(dir, "tmp.key"),
    certfile = join(dir, "tmp.pem");
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "3",
      "-keyout",
      keyfile,
      "-out",
      certfile,
      "-subj",
      "/CN=public.example.test",
      "-addext",
      "subjectAltName=DNS:public.example.test",
    ],
    { stdio: "ignore" },
  );
  const cert = readFileSync(certfile);
  const server = https.createServer(
    { cert, key: readFileSync(keyfile) },
    (req, res) => res.end("ok"),
  );
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => server.close());
  t.mock.method(dns, "lookup", async () => [{ address: "8.8.8.8", family: 4 }]);
  const get = https.get;
  t.mock.method(https, "get", (options, cb) =>
    get(
      {
        ...options,
        hostname: "127.0.0.1",
        ca: cert,
        port: server.address().port,
      },
      cb,
    ),
  );
  const p = (host) =>
    probe({
      url: "https://" + host + ".example.test",
      expected: 200,
      timeout: 3,
    });
  const valid = await p("public");
  assert.equal(valid.outcome, "Pass");
  assert(valid.expiry > Date.now());
  const mismatch = await p("wrong");
  assert.equal(mismatch.reason, "Certificate mismatch");
  assert.equal(mismatch.outcome, "Fail");
});

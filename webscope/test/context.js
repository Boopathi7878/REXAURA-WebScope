import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
const env = process.env;
if (
  !env.TEST_MONGO ||
  !env.TEST_REDIS ||
  !/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/webscope_test(\?|$)/.test(
    env.TEST_MONGO,
  ) ||
  !/^redis:\/\/(127\.0\.0\.1|localhost):\d+$/.test(env.TEST_REDIS)
)
  throw Error("Set isolated loopback TEST_MONGO and TEST_REDIS. See README.");
env.MONGODB_URI = env.TEST_MONGO;
env.REDIS_URL = env.TEST_REDIS;
env.QUEUE_PREFIX = "test-" + randomUUID();
env.APP_ORIGIN = "http://127.0.0.1:18808";
env.SMTP_HOST = "127.0.0.1";
env.SMTP_PORT = "18809";
env.SMTP_FROM = "alerts@example.test";
env.SMTP_USER = "";
const { db, close, indexes, jobs } = await import("../server/db.js");
if (db.databaseName !== "webscope_test")
  throw Error("Expected isolated database");
await db.dropDatabase();
await indexes();
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, timeout = 15000) {
  const t = Date.now();
  while (!(await fn())) {
    if (Date.now() - t > timeout) throw Error("Test timed out");
    await wait(50);
  }
}
export async function fixture() {
  let code = 200,
    count = 0;
  const s = createServer((req, res) => {
    count++;
    const i = Number(req.url.slice(1));
    const mixed = env.PROFILE === "mixed" && Number.isFinite(i);
    const delay = mixed
      ? i % 100 < 5
        ? 3000
        : i % 100 < 15
          ? 1000
          : 300
      : Number(env.BENCH_MS || 100);
    setTimeout(() => {
      res.writeHead(mixed && i % 100 === 0 ? 503 : code, {
        "content-type": "text/html",
      });
      res.end("<title>Fixture</title><h1>Service</h1>");
    }, delay);
  });
  await new Promise((r) => s.listen(18810, "127.0.0.1", r));
  return {
    count: () => count,
    set: (v) => (code = v),
    stop: () => {
      s.close();
      s.closeAllConnections();
    },
    transport: async (url, signal) => {
      const res = await fetch(
        "http://127.0.0.1:18810/" +
          (url.hostname.match(/^site(\d+)\./)?.[1] || "test"),
        { signal },
      );
      return {
        body: await res.text(),
        status: res.status,
        headers: Object.fromEntries(res.headers),
      };
    },
  };
}
export async function finish() {
  await jobs.obliterate({ force: true });
  await close();
}

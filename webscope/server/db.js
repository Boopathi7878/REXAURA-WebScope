import { MongoClient } from "mongodb";
import Redis from "ioredis";
import { Queue } from "bullmq";
import { id, encode, login } from "./core.js";
export const env = process.env;
export const prefix = env.QUEUE_PREFIX || "webscope";
export const origin = new URL(env.APP_ORIGIN || "http://localhost:8080").origin;
export const mongo = new MongoClient(
  env.MONGODB_URI || "mongodb://127.0.0.1:27017/webscope?replicaSet=rs0",
  { maxPoolSize: 60, serverSelectionTimeoutMS: 5000 },
);
export const db = mongo.db();
export const redis = new Redis(env.REDIS_URL || "redis://127.0.0.1:6379", {
  maxRetriesPerRequest: null,
});
export const jobs = new Queue("checks", {
  connection: redis,
  prefix,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 1500, jitter: 0.3 },
    removeOnComplete: true,
    removeOnFail: 2000,
  },
});
export const col = (name) => db.collection(name);
export async function tx(fn) {
  return mongo.withSession((s) =>
    s.withTransaction(() => fn({ session: s }), {
      writeConcern: { w: "majority" },
      readConcern: { level: "snapshot" },
    }),
  );
}
export async function close() {
  await jobs.close();
  redis.disconnect();
  await mongo.close();
}
export async function indexes() {
  const idx = (n, k, opt = {}) => col(n).createIndex(k, opt);
  const uniq = { unique: true };
  await Promise.all([
    idx("hourly", { org: 1, hour: -1 }),
    idx("hourly", { expires: 1 }, { expireAfterSeconds: 0 }),
    idx("users", { email: 1 }, uniq),
    idx("sessions", { expires: 1 }, { expireAfterSeconds: 0 }),
    idx("clients", { org: 1, name: 1 }, uniq),
    idx("monitors", { org: 1, clientId: 1, name: 1 }),
    idx(
      "monitors",
      { org: 1, url: 1, kind: 1 },
      { ...uniq, partialFilterExpression: { archived: false } },
    ),
    idx("monitors", { enabled: 1, due: 1 }),
    idx("results", { org: 1, monitor: 1, at: -1 }),
    idx("results", { expires: 1 }, { expireAfterSeconds: 0 }),
    idx(
      "incidents",
      { org: 1, monitor: 1 },
      { ...uniq, partialFilterExpression: { open: true } },
    ),
    idx("incidents", { org: 1, open: 1, at: -1 }),
    idx("events", { org: 1, at: -1 }),
    idx("events", { org: 1, monitor: 1, at: -1 }),
    idx("mail", { status: 1, due: 1 }),
    idx("mail", { org: 1, at: -1 }),
    idx("audit", { org: 1, at: -1 }),
    idx("heartbeats", { at: 1 }, { expireAfterSeconds: 180 }),
  ]);
}
export async function provision(email, password, title = "REXAURA") {
  const credentials = login.parse({ email, password });
  const existing = await col("users").findOne({ email: credentials.email });
  if (existing) {
    if (existing.role !== "Admin") throw Error("Email already assigned");
    return existing.org;
  }
  const org = id(),
    secret = await encode(password);
  await tx(async (opt) => {
    await col("orgs").insertOne({ _id: org, name: title, notify: null }, opt);
    await col("users").insertOne(
      {
        _id: id(),
        org,
        email: credentials.email,
        secret,
        role: "Admin",
        clientId: null,
      },
      opt,
    );
  });
  return org;
}
export async function audit(u, action, resource, opt = {}) {
  await col("audit").insertOne(
    { _id: id(), org: u.org, actor: u.email, action, resource, at: new Date() },
    opt,
  );
}
export function heartbeat(service) {
  const key = id();
  const ping = () =>
    col("heartbeats")
      .updateOne(
        { _id: key },
        { $set: { service, at: new Date() } },
        { upsert: true },
      )
      .catch(() => console.error("Heartbeat unavailable"));
  ping();
  const interval = setInterval(ping, 10000);
  return async () => {
    clearInterval(interval);
    await col("heartbeats").deleteOne({ _id: key });
  };
}

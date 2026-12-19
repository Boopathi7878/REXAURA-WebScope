import { Worker } from "bullmq";
import { col, tx, redis, jobs, prefix, env } from "./db.js";
import { id, state, hash } from "./core.js";
import { probe } from "./probe.js";
import nodemailer from "nodemailer";

// MongoDB owns the schedule. Unfinished leases expire even if Redis loses its queue.
export async function dispatch(limit = 250) {
  const now = new Date();
  const batch = await col("monitors")
    .find(
      { enabled: true, due: { $lte: now } },
      { projection: { _id: 1, due: 1, rev: 1 } },
    )
    .sort({ due: 1 })
    .limit(limit)
    .toArray();
  if (!batch.length) return 0;
  const lease = id();
  await col("monitors").bulkWrite(
    batch.map((m) => ({
      updateOne: {
        filter: { _id: m._id, rev: m.rev, enabled: true, due: m.due },
        update: { $set: { lease, due: new Date(Date.now() + 90000) } },
      },
    })),
    { ordered: false },
  );
  const claimed = await col("monitors")
    .find(
      { _id: { $in: batch.map((m) => m._id) }, lease },
      { projection: { _id: 1 } },
    )
    .toArray();
  if (claimed.length)
    await jobs.addBulk(
      claimed.map((m) => ({
        name: "check",
        data: { monitor: m._id, lease },
        opts: { jobId: m._id + "-" + lease },
      })),
    );
  return claimed.length;
}
export async function commit(m, result) {
  return tx(async (opt) => {
    const current = await col("monitors").findOne(
      { _id: m._id, lease: m.lease, rev: m.rev, enabled: true },
      opt,
    );
    if (!current || !m.lease) return false;
    const { org, clientId, name } = current;
    const base = { org, clientId, monitor: m._id };
    const maintenance = !!(current.muteUntil && current.muteUntil > result.at);
    const r = { ...result, maintenance };
    const { update, events } = state(current, r);
    const due = new Date(
      Math.max(
        Date.now() + 1000,
        current.scheduled.getTime() + current.interval * 1000,
      ),
    );
    await col("monitors").updateOne(
      { _id: m._id },
      { $set: { ...update, lease: null, due, scheduled: due } },
      opt,
    );
    const key = m._id + "-" + m.lease;
    await col("results").insertOne(
      {
        _id: key,
        ...base,
        ...r,
        expires: new Date(+r.at + Number(env.RAW_DAYS || 30) * 86400000),
      },
      opt,
    );
    if (!maintenance && r.outcome !== "Unknown") {
      const hour = new Date(Math.floor(+r.at / 3600000) * 3600000);
      await col("hourly").updateOne(
        { _id: m._id + "-" + Number(hour) },
        {
          $setOnInsert: {
            ...base,
            hour,
            expires: new Date(+hour + 366 * 86400000),
          },
          $inc: { total: 1, passed: Number(r.outcome === "Pass"), ms: r.ms },
        },
        { ...opt, upsert: true },
      );
    }
    for (const e of events) {
      const event = {
        ...base,
        ...e,
        _id: id(),
        name,
        at: r.at,
        reason: r.reason,
        evidence: key,
      };
      if (e.type === "Outage confirmed")
        await col("incidents").insertOne(
          {
            _id: e.incident,
            ...base,
            name,
            at: r.at,
            open: true,
            status: "Open",
            reason: r.reason,
            notes: [],
          },
          opt,
        );
      if (e.type === "Recovered")
        await col("incidents").updateOne(
          { _id: e.incident, org },
          { $set: { open: false, status: "Resolved", resolved: r.at } },
          opt,
        );
      await col("events").insertOne(event, opt);
      const settings = await col("orgs").findOne({ _id: org }, opt);
      if (settings?.notify && env.SMTP_HOST)
        await col("mail").insertOne(
          {
            _id: event._id,
            org,
            at: r.at,
            subject: e.type,
            name,
            to: settings.notify,
            due: new Date(),
            status: "Queued",
            attempts: 0,
          },
          opt,
        );
    }
    return true;
  });
}
export function startWorker(transport) {
  const w = new Worker(
    "checks",
    async (job) => {
      const { monitor, lease } = job.data;
      const m = await col("monitors").findOne({
        _id: monitor,
        lease,
        enabled: true,
      });
      if (!m) return;
      const key = prefix + ":host:" + hash(new URL(m.url).hostname);
      const n = await redis.eval(
        "local n=redis.call('incr',KEYS[1]);if n==1 then redis.call('expire',KEYS[1],1) end;return n",
        1,
        key,
      );
      if (n > 4) {
        await col("monitors").updateOne(
          { _id: monitor, lease },
          {
            $set: {
              due: new Date(Date.now() + 1000 + Math.random() * 4000),
              lease: null,
            },
          },
        );
        return;
      }
      return commit(m, await probe(m, transport));
    },
    { connection: redis, prefix, concurrency: Number(env.CONCURRENCY || 32) },
  );
  w.on("error", (e) => console.error("Queue error", e.name));
  w.on("failed", (job, error) =>
    console.error("Check failed", job?.id, error.name),
  );
  return w;
}
export function smtp() {
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 587),
    secure: env.SMTP_PORT === "465",
    requireTLS:
      env.SMTP_PORT !== "465" &&
      !["mailpit", "127.0.0.1", "localhost"].includes(env.SMTP_HOST),
    auth: env.SMTP_USER
      ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD }
      : undefined,
    connectionTimeout: 7000,
    greetingTimeout: 7000,
    socketTimeout: 15000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}
export async function deliver() {
  const lease = id();
  const m = await col("mail").findOneAndUpdate(
    { status: { $in: ["Queued", "Sending"] }, due: { $lte: new Date() } },
    {
      $set: { status: "Sending", due: new Date(Date.now() + 120000), lease },
      $inc: { attempts: 1 },
    },
    { returnDocument: "after", sort: { due: 1 } },
  );
  if (!m) return false;
  const org = await col("orgs").findOne({ _id: m.org });
  let update = { status: "Skipped" };
  if (env.SMTP_HOST && org?.notify === m.to) {
    try {
      const info = await smtp().sendMail({
        from: env.SMTP_FROM,
        to: m.to,
        subject: "WebScope | " + m.subject,
        messageId: "<" + m._id + "@webscope.local>",
        text:
          m.name +
          " — " +
          m.subject +
          " at " +
          m.at.toISOString() +
          ". Review the incident timeline in WebScope.",
      });
      update = { status: "Sent", messageId: info.messageId };
    } catch (e) {
      update = {
        status: m.attempts >= 5 || e.responseCode >= 500 ? "Failed" : "Queued",
        due: new Date(Date.now() + 2 ** m.attempts * 5000),
        reason: "SMTP delivery failed",
      };
    }
  }
  await col("mail").updateOne({ _id: m._id, lease }, { $set: update });
  return true;
}
export function poll(fn, delay) {
  let active = true,
    busy;
  const run = () => {
    if (active)
      busy = fn()
        .catch((e) => console.error("Background task failed", e.name))
        .finally(() => {
          if (active) setTimeout(run, delay).unref();
        });
  };
  run();
  return async () => {
    active = false;
    await busy;
  };
}

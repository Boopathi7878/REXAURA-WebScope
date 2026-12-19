import { fixture, until, finish } from "./context.js";
import { col, jobs } from "../server/db.js";
import { initial, id, config } from "../server/core.js";
import { startWorker, dispatch, poll } from "../server/engine.js";
const cycles = Number(process.env.CYCLES || 1);
const site = await fixture(),
  n = 1000,
  org = id(),
  worker = startWorker(site.transport);
const now = new Date();
let stop;
try {
  await col("monitors").insertMany(
    Array.from({ length: n }, (_, i) => ({
      _id: id(),
      org,
      ...config.parse({
        name: "Host " + i,
        url: "https://site" + i + ".example.test/",
      }),
      ...initial(),
      enabled: true,
      archived: false,
      rev: id(),
      due: now,
      scheduled: now,
    })),
  );
  const start = +now;
  stop = poll(dispatch, 250);
  for (let i = 1; i <= cycles; i++)
    await until(
      async () => (await col("results").countDocuments({ org })) >= n * i,
      65000,
    );
  await stop();
  const elapsed = Date.now() - start;
  const records = await col("results").find({ org }).sort({ at: 1 }).toArray();
  for (let i = 0; i < cycles; i++) {
    const round = records.slice(i * n, i * n + n);
    console.log({
      round: i + 1,
      distinct: new Set(round.map((r) => r.monitor)).size,
      p95Ms: round[949].at - start - i * 60000,
      lastMs: round.at(-1).at - start - i * 60000,
    });
    if (
      new Set(round.map((r) => r.monitor)).size !== n ||
      round.at(-1).at - start - i * 60000 >= 60000
    )
      throw Error("Round missed");
  }
  const summary = {
    concurrency: Number(process.env.CONCURRENCY || 32),
    total: records.length,
    distinct: new Set(records.map((r) => r.monitor)).size,
    requests: site.count(),
    passed: records.filter((r) => r.outcome === "Pass").length,
    incidents: await col("incidents").countDocuments({ org }),
    elapsedMs: elapsed,
    queueFailures: await jobs.getFailedCount(),
  };
  console.log(JSON.stringify(summary));
  const mixed = process.env.PROFILE === "mixed";
  if (
    summary.incidents !== (mixed && cycles >= 3 ? 10 : 0) ||
    elapsed > 60000 * cycles ||
    summary.total !== n * cycles ||
    summary.passed !== (mixed ? n - 10 : n) * cycles ||
    summary.distinct !== n ||
    summary.requests !== n * cycles ||
    summary.queueFailures
  )
    throw Error("Capacity acceptance failed");
} finally {
  await stop?.();
  await worker.close();
  site.stop();
  await finish();
}

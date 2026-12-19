import express from "express";
import helmet from "helmet";
import { z } from "zod";
import PDFDocument from "pdfkit";
import { col, tx, redis, env, jobs, origin, audit, prefix } from "./db.js";
import {
  config,
  scope,
  access,
  name,
  login,
  encode,
  matches,
  id,
  token,
  hash,
  initial,
  pct,
} from "./core.js";
import { target } from "./probe.js";
import { smtp } from "./engine.js";
const app = express();
export default app;
app.disable("x-powered-by");
app.use(
  helmet({
    strictTransportSecurity: origin.startsWith("https:") ? undefined : false,
    contentSecurityPolicy: {
      directives: {
        "upgrade-insecure-requests": origin.startsWith("https:") ? [] : null,
        "frame-ancestors": ["'none'"],
      },
    },
  }),
);
app.use(express.json({ limit: "12kb" }));
const api = express.Router();
app.use("/api/v1", api);
function problem(code, message) {
  throw Object.assign(new Error(message), { publicCode: code });
}
function allowed(user, ...roles) {
  if (!access(user, roles)) problem(403, "Insufficient permissions");
}
function found(x) {
  if (!x) problem(404, "Record unavailable");
  return x;
}
const write = (u) => allowed(u, "Admin", "Engineer");
const admin = (u) => allowed(u, "Admin");
const key = (req) => z.uuid().parse(req.params.id);
async function limit(k, max) {
  const n = await redis.eval(
    "local n=redis.call('incr',KEYS[1]);if n==1 then redis.call('expire',KEYS[1],60) end;return n",
    1,
    prefix + ":limit:" + k,
  );
  if (n > max) problem(429, "Too many requests. Try again in a minute.");
}
const cookie = {
  httpOnly: true,
  sameSite: "strict",
  secure: origin.startsWith("https:"),
  path: "/",
};
const cookieName = cookie.secure ? "__Host-webscope" : "webscope";
// A missed schedule must not leave an old observation labelled healthy.
const staleBefore = () => new Date(Date.now() - 60000);
const displayState = (m) =>
  !m.enabled ? "Paused" : m.scheduled < staleBefore() ? "Overdue" : m.health;
const send = (res, data, meta = {}) => res.json({ data, meta });
api.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (
    req.method !== "GET" &&
    (req.headers.origin !== origin || !req.is("application/json"))
  )
    problem(403, "Use the configured application origin and JSON.");
  next();
});
const dummy = await encode(token());
api.post("/auth/login", async (req, res) => {
  await limit("ip:" + req.ip, 25);
  const { email, password } = login.parse(req.body);
  await limit("login:" + hash(email), 10);
  const user = await col("users").findOne({ email });
  if (!(await matches(password, user?.secret || dummy)) || !user)
    problem(401, "Incorrect email or password.");
  const s = token(),
    ttl = 8 * 3600000;
  await col("sessions").insertOne({
    _id: hash(s),
    user: user._id,
    expires: new Date(Date.now() + ttl),
  });
  res.cookie(cookieName, s, { ...cookie, maxAge: ttl });
  send(res, true);
});
api.use(async (req, res, next) => {
  const s = req.headers.cookie
    ?.split(/;\s*/)
    .find((x) => x.startsWith(cookieName + "="))
    ?.split("=")[1];
  if (!s) problem(401, "Sign in to continue.");
  const row = await col("sessions").findOne({
    _id: hash(s),
    expires: { $gt: new Date() },
  });
  const u =
    row &&
    (await col("users").findOne(
      { _id: row.user },
      { projection: { secret: 0 } },
    ));
  if (!u) problem(401, "Session expired.");
  req.session = row._id;
  req.u = u;
  req.scope = scope(u);
  await limit("user:" + u._id, 300);
  next();
});
api.post("/auth/logout", async (req, res) => {
  await col("sessions").deleteOne({ _id: req.session });
  res.clearCookie(cookieName, cookie);
  send(res, true);
});
api.get("/me", async (req, res) => {
  const org = await col("orgs").findOne({ _id: req.u.org });
  send(res, {
    ...req.u,
    title: org.name,
    notify: req.u.role === "Admin" ? org.notify : undefined,
    smtp: !!env.SMTP_HOST,
  });
});
api.get("/overview", async (req, res) => {
  const s = req.scope;
  const start = new Date(
    Math.floor(Date.now() / 3600000) * 3600000 - 23 * 3600000,
  );
  const [states, open, series] = await Promise.all([
    col("monitors")
      .aggregate([
        { $match: { ...s, archived: false } },
        {
          $group: {
            _id: {
              $cond: [
                "$enabled",
                {
                  $cond: [
                    { $lt: ["$scheduled", staleBefore()] },
                    "Overdue",
                    "$health",
                  ],
                },
                "Paused",
              ],
            },
            count: { $sum: 1 },
          },
        },
      ])
      .toArray(),
    col("incidents").countDocuments({ ...s, open: true }),
    col("hourly")
      .aggregate([
        { $match: { ...s, hour: { $gte: start } } },
        {
          $group: {
            _id: "$hour",
            passed: { $sum: "$passed" },
            total: { $sum: "$total" },
            ms: { $sum: "$ms" },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
  ]);
  const sum = (k) => series.reduce((n, x) => n + x[k], 0);
  send(res, {
    states: Object.fromEntries(states.map((x) => [x._id, x.count])),
    open,
    series,
    start,
    checks: sum("total"),
    rate: pct(sum("passed"), sum("total")),
    latency: sum("total") ? Math.round(sum("ms") / sum("total")) : null,
  });
});
function pagination(req) {
  return {
    page: z.coerce
      .number()
      .int()
      .min(1)
      .max(10000)
      .default(1)
      .parse(req.query.page),
    size: z.coerce
      .number()
      .int()
      .min(1)
      .max(100)
      .default(20)
      .parse(req.query.size),
  };
}
async function list(
  req,
  res,
  collection,
  filter,
  sort = { at: -1 },
  projection = {},
) {
  const { page, size } = pagination(req);
  const [data, total] = await Promise.all([
    col(collection)
      .find(filter, { projection })
      .sort({ ...sort, _id: 1 })
      .skip((page - 1) * size)
      .limit(size)
      .toArray(),
    col(collection).countDocuments(filter),
  ]);
  if (collection === "monitors")
    for (const m of data) m.display = displayState(m);
  send(res, data, { page, size, total });
}
const hide = {
  lease: 0,
  rev: 0,
  org: 0,
  contains: 0,
  equals: 0,
  jsonPath: 0,
  digest: 0,
  "last.digest": 0,
};
api.get("/monitors", async (req, res) => {
  const filter = { ...req.scope, archived: false };
  if (req.query.q)
    filter.name = {
      $regex: z
        .string()
        .max(80)
        .parse(req.query.q)
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      $options: "i",
    };
  if (req.query.state === "Paused") filter.enabled = false;
  else if (req.query.state === "Overdue") {
    filter.enabled = true;
    filter.scheduled = { $lt: staleBefore() };
  } else if (req.query.state) {
    filter.enabled = true;
    filter.scheduled = { $gte: staleBefore() };
    filter.health = z.string().max(20).parse(req.query.state);
  }
  if (req.query.kind)
    filter.kind = z.enum(["Website", "API"]).parse(req.query.kind);
  await list(req, res, "monitors", filter, { name: 1 }, hide);
});
api.get("/monitors/:id", async (req, res) => {
  const m = found(
    await col("monitors").findOne(
      { ...req.scope, _id: key(req) },
      { projection: req.u.role === "Admin" ? { lease: 0, rev: 0 } : hide },
    ),
  );
  send(res, { ...m, display: displayState(m) });
});
api.get("/monitors/:id/results", async (req, res) =>
  list(
    req,
    res,
    "results",
    { ...req.scope, monitor: key(req) },
    { at: -1 },
    { digest: 0 },
  ),
);
async function save(req, res) {
  admin(req.u);
  const input = config.parse(req.body);
  input.url = target(input.url).href;
  const org = req.u.org,
    _id = req.params.id ? key(req) : id();
  if (input.clientId)
    found(await col("clients").findOne({ _id: input.clientId, org }));
  const now = new Date();
  await tx(async (opt) => {
    const data = {
      ...input,
      ...initial(),
      rev: id(),
      lease: null,
      due: now,
      scheduled: now,
      last: null,
      lastAt: null,
      digest: null,
    };
    if (req.params.id) {
      const before = found(
        await col("monitors").findOne({ _id, org, archived: false }, opt),
      );
      if (before.incident || before.clientId !== input.clientId)
        problem(
          409,
          "Resolve the open incident first. Client ownership cannot change.",
        );
      if (before.url !== input.url || before.kind !== input.kind)
        problem(409, "Create a new monitor for a different target.");
      await col("monitors").updateOne({ _id, org }, { $set: data }, opt);
    } else
      await col("monitors").insertOne(
        { _id, org, ...data, enabled: true, archived: false, created: now },
        opt,
      );
    await audit(
      req.u,
      req.params.id ? "Monitor updated" : "Monitor created",
      _id,
      opt,
    );
  });
  send(res, { _id });
}
api.post("/monitors", save);
api.put("/monitors/:id", save);
api.post("/monitors/:id/actions", async (req, res) => {
  const { action } = z
    .object({
      action: z.enum([
        "Pause",
        "Resume",
        "Archive",
        "Check now",
        "Mute 1h",
        "End maintenance",
      ]),
    })
    .parse(req.body);
  if (action === "Check now") write(req.u);
  else admin(req.u);
  const filter = { ...req.scope, _id: key(req), archived: false };
  await tx(async (opt) => {
    const m = found(await col("monitors").findOne(filter, opt));
    if (action === "Archive" && m.incident)
      problem(409, "Resolve the incident before archiving.");
    const now = new Date();
    if (action === "Check now" && (!m.enabled || (m.lease && m.due > now)))
      problem(409, "Paused or already checking.");
    const set = { rev: id(), lease: null, due: now, scheduled: now };
    if (action === "Pause" || action === "Archive") {
      set.enabled = false;
      set.archived = action === "Archive";
    }
    if (action === "Resume") set.enabled = true;
    if (action === "Mute 1h") set.muteUntil = new Date(Date.now() + 3600000);
    if (action === "End maintenance") set.muteUntil = null;
    await col("monitors").updateOne(filter, { $set: set }, opt);
    await audit(req.u, action, m._id, opt);
  });
  send(res, true);
});
api.get("/events", async (req, res) =>
  list(req, res, "events", req.scope, { at: -1 }, { before: 0, after: 0 }),
);
api.get("/incidents", async (req, res) =>
  list(
    req,
    res,
    "incidents",
    { ...req.scope, ...(req.query.open === "true" ? { open: true } : {}) },
    { open: -1, at: -1 },
    ["Client", "Support"].includes(req.u.role) ? { notes: 0 } : {},
  ),
);
api.post("/incidents/:id", async (req, res) => {
  write(req.u);
  const { action, note } = z
    .object({
      action: z.enum(["Acknowledge", "Investigate", "Resolve"]),
      note: z.string().trim().max(600).default(""),
    })
    .parse(req.body);
  if (action === "Resolve" && !note) problem(400, "Enter a resolution note.");
  await tx(async (opt) => {
    const item = found(
      await col("incidents").findOne(
        { ...req.scope, _id: key(req), open: true },
        opt,
      ),
    );
    const done = action === "Resolve",
      at = new Date();
    const status = {
      Acknowledge: "Acknowledged",
      Investigate: "Investigating",
      Resolve: "Resolved",
    }[action];
    await col("incidents").updateOne(
      { _id: item._id },
      {
        $set: { status, open: !done, ...(done ? { resolved: at } : {}) },
        $push: {
          notes: {
            $each: [{ action, note, at, actor: req.u.email }],
            $slice: -100,
          },
        },
      },
      opt,
    );
    if (done)
      await col("monitors").updateOne(
        { _id: item.monitor, org: item.org, incident: item._id },
        {
          $set: {
            ...initial(),
            rev: id(),
            lease: null,
            due: at,
            scheduled: at,
          },
        },
        opt,
      );
    await audit(req.u, action, item._id, opt);
  });
  send(res, true);
});
api.get("/clients", async (req, res) => {
  admin(req.u);
  await list(req, res, "clients", req.scope, { name: 1 });
});
api.post("/clients", async (req, res) => {
  admin(req.u);
  const data = { _id: id(), org: req.u.org, name: name.parse(req.body.name) };
  await tx(async (opt) => {
    await col("clients").insertOne(data, opt);
    await audit(req.u, "Client created", data._id, opt);
  });
  send(res, data);
});
api.get("/users", async (req, res) => {
  admin(req.u);
  await list(req, res, "users", req.scope, { email: 1 }, { secret: 0 });
});
api.post("/users", async (req, res) => {
  admin(req.u);
  const { email, password, role, clientId } = login
    .extend({
      role: z.enum(["Client", "Engineer", "Support"]),
      clientId: z.uuid().nullable().default(null),
    })
    .parse(req.body);
  const org = req.u.org;
  if (role === "Client")
    found(await col("clients").findOne({ _id: clientId, org }));
  const secret = await encode(password),
    _id = id();
  await tx(async (opt) => {
    await col("users").insertOne(
      {
        _id,
        org,
        email,
        secret,
        role,
        clientId: role === "Client" ? clientId : null,
      },
      opt,
    );
    await audit(req.u, "User created", _id, opt);
  });
  send(res, { _id });
});
api.delete("/users/:id", async (req, res) => {
  admin(req.u);
  await tx(async (opt) => {
    const u = found(
      await col("users").findOneAndDelete(
        { _id: key(req), org: req.u.org, role: { $ne: "Admin" } },
        opt,
      ),
    );
    await col("sessions").deleteMany({ user: u._id }, opt);
    await audit(req.u, "User removed", u._id, opt);
  });
  send(res, true);
});
api.get("/mail", async (req, res) => {
  admin(req.u);
  await list(req, res, "mail", req.scope);
});
api.get("/audit", async (req, res) => {
  admin(req.u);
  await list(req, res, "audit", req.scope);
});
api.post("/settings/email", async (req, res) => {
  admin(req.u);
  const notify = z.email().nullable().parse(req.body.notify);
  if (notify) {
    if (!env.SMTP_HOST) problem(400, "Configure SMTP first.");
    try {
      await smtp().verify();
    } catch {
      problem(503, "SMTP connection failed.");
    }
  }
  await tx(async (opt) => {
    await col("orgs").updateOne({ _id: req.u.org }, { $set: { notify } }, opt);
    await audit(
      req.u,
      notify ? "Email enabled" : "Email disabled",
      req.u.org,
      opt,
    );
  });
  send(res, true);
});
api.get("/system", async (req, res) => {
  admin(req.u);
  const services = await col("heartbeats")
    .find({ at: { $gt: new Date(Date.now() - 35000) } })
    .toArray();
  send(res, {
    workers: services.filter((x) => x.service === "Worker").length,
    schedulers: services.filter((x) => x.service === "Scheduler").length,
    queues: await jobs.getJobCounts("waiting", "active", "failed", "delayed"),
  });
});
api.get("/monitors/:id/report.pdf", async (req, res) => {
  const m = found(
    await col("monitors").findOne({ ...req.scope, _id: key(req) }),
  );
  const since = new Date(
    Math.floor(Date.now() / 3600000) * 3600000 - 167 * 3600000,
  );
  const rows = await col("hourly")
    .aggregate([
      { $match: { ...req.scope, monitor: m._id, hour: { $gte: since } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$hour" } },
          total: { $sum: "$total" },
          passed: { $sum: "$passed" },
          ms: { $sum: "$ms" },
        },
      },
      { $sort: { _id: 1 } },
    ])
    .toArray();
  res.attachment("WebScope-report.pdf");
  const pdf = new PDFDocument({ size: "A4", margin: 48 });
  pdf.pipe(res);
  pdf
    .fillColor("#8b2d0b")
    .font("Helvetica-Bold")
    .fontSize(12)
    .text("REXAURA    /    WEBSCOPE")
    .moveDown(2);
  pdf
    .fillColor("#222832")
    .fontSize(23)
    .text(m.name)
    .moveDown(0.5)
    .fontSize(11)
    .font("Helvetica")
    .text(new URL(m.url).hostname)
    .moveDown();
  pdf
    .text(
      "Check history from " +
        since.toISOString() +
        " through " +
        new Date().toISOString(),
    )
    .moveDown(2);
  pdf
    .font("Courier-Bold")
    .text("DATE (UTC)     CHECKS     PASSED    PASS RATE     MEAN TIME")
    .moveDown();
  pdf.font("Courier");
  if (!rows.length) pdf.text("No eligible results.");
  for (const r of rows)
    pdf
      .text(
        [
          r._id,
          String(r.total).padStart(9),
          String(r.passed).padStart(9),
          (pct(r.passed, r.total) + "%").padStart(11),
          (Math.round(r.ms / r.total) + " ms").padStart(12),
        ].join("  "),
      )
      .moveDown();
  pdf
    .moveDown()
    .font("Helvetica")
    .fontSize(10)
    .text(
      "Pass rate counts successful checks divided by completed checks. Maintenance and unknown outcomes are excluded. Missing hours have no observations. This is a sample-based measure, not a time-based SLA.",
    )
    .end();
});
app.use("/api", (_req, res) =>
  res.status(404).json({ error: "Unknown endpoint" }),
);
app.use(express.static("dist"));
app.use((e, req, res, next) => {
  if (res.headersSent) return next(e);
  if (e instanceof z.ZodError)
    return res
      .status(400)
      .json({
        error: e.issues[0].path.join(".") + " — " + e.issues[0].message,
      });
  if (e.code === "POLICY")
    return res
      .status(400)
      .json({
        error:
          "Use a public HTTP(S) URL on its default port, without credentials, queries or fragments.",
      });
  if (e.code === 11000)
    return res.status(409).json({ error: "This record already exists." });
  if (e.publicCode) return res.status(e.publicCode).json({ error: e.message });
  if (e.status === 400 || e.status === 413)
    return res.status(e.status).json({ error: "Invalid request body." });
  console.error("Request error", e.name);
  res.status(503).json({ error: "Service unavailable. Retry shortly." });
});

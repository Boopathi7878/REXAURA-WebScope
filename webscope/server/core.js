import { z } from "zod";
import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
export const id = randomUUID;
export const token = () => randomBytes(32).toString("hex");
export const hash = (x) => createHash("sha256").update(x).digest("hex");
const derive = (password, salt) =>
  promisify(scrypt)(password, salt, 64, {
    N: 32768,
    r: 8,
    p: 3,
    maxmem: 64 * 1024 * 1024,
  });
export async function encode(password) {
  const salt = token();
  return salt + "." + (await derive(password, salt)).toString("hex");
}
export async function matches(password, stored) {
  const [salt, h] = stored.split(".");
  return timingSafeEqual(await derive(password, salt), Buffer.from(h, "hex"));
}
export const name = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\x00-\x1F]+$/);
export const login = z.object({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(12).max(128),
});
export const config = z.strictObject({
  name,
  url: z.string().trim().min(8).max(1600),
  clientId: z.uuid().nullable().default(null),
  kind: z.enum(["Website", "API"]).default("Website"),
  interval: z.int().min(60).max(86400).default(60),
  timeout: z.int().min(1).max(20).default(10),
  expected: z.int().min(200).max(599).default(200),
  contains: z.string().max(200).default(""),
  jsonPath: z
    .string()
    .max(120)
    .regex(/^[a-zA-Z0-9_.-]*$/)
    .default(""),
  equals: z.string().max(120).default(""),
  failAfter: z.int().min(1).max(10).default(3),
  recoverAfter: z.int().min(1).max(10).default(2),
  watchChanges: z.boolean().default(false),
  warnDays: z.int().min(1).max(90).default(15),
});
export function initial() {
  return {
    health: "Pending",
    failures: 0,
    passes: 0,
    incident: null,
    warning: false,
  };
}
export function state(m, r) {
  const update = {
    lastAt: r.at,
    last: r,
    failures: m.failures,
    passes: m.passes,
    incident: m.incident,
    health: m.health,
  };
  const events = [];
  if (r.maintenance || r.outcome === "Unknown") {
    update.health = r.maintenance ? "Maintenance" : "Unknown";
    update.failures = update.passes = 0;
    return { update, events };
  }
  if (r.outcome === "Fail") {
    update.failures++;
    update.passes = 0;
    if (!m.incident && update.failures >= m.failAfter) {
      update.incident = id();
      events.push({ type: "Outage confirmed", incident: update.incident });
    }
    update.health = update.incident ? "Down" : "Verifying";
  } else {
    update.failures = 0;
    update.passes++;
    if (m.incident && update.passes >= m.recoverAfter) {
      events.push({ type: "Recovered", incident: m.incident });
      update.incident = null;
    }
    update.health = update.incident ? "Recovering" : "Healthy";
    if (m.watchChanges && r.digest) {
      if (m.digest && m.digest !== r.digest)
        events.push({
          type: "Content changed",
          before: m.digest,
          after: r.digest,
        });
      update.digest = r.digest;
    }
  }
  if (r.expiry) {
    update.warning = r.expiry - r.at <= m.warnDays * 86400000;
    if (update.warning && !m.warning)
      events.push({ type: "Certificate expires soon" });
  }
  return { update, events };
}
export const scope = (user) =>
  user.role === "Client"
    ? { org: user.org, clientId: user.clientId }
    : { org: user.org };
export const access = (user, roles) => roles.includes(user.role);
export function pct(passed, total) {
  return total ? Math.round((passed * 10000) / total) / 100 : null;
}

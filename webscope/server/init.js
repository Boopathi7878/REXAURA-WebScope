import { env, close, indexes, provision } from "./db.js";
try {
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD)
    throw Error("Set ADMIN_EMAIL and ADMIN_PASSWORD first.");
  await indexes();
  await provision(env.ADMIN_EMAIL, env.ADMIN_PASSWORD);
  console.log("Database and administrator ready.");
} finally {
  await close();
}

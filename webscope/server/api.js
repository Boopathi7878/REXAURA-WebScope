import app from "./app.js";
import { env, close, mongo } from "./db.js";
await mongo.connect();
const server = app.listen(
  Number(env.PORT || 8080),
  env.BIND || "127.0.0.1",
  () => console.log("WebScope API ready"),
);
for (const sig of ["SIGTERM", "SIGINT"])
  process.once(sig, () => server.close(() => close()));

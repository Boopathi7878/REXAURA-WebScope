import { dispatch, poll } from "./engine.js";
import { close, heartbeat } from "./db.js";
const stopHeart = heartbeat("Scheduler");
const stop = poll(dispatch, 250);
for (const sig of ["SIGINT", "SIGTERM"])
  process.once(sig, async () => {
    await stop();
    await stopHeart();
    await close();
  });

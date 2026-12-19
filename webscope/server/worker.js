import { startWorker, poll, deliver } from "./engine.js";
import { close, heartbeat } from "./db.js";
const w = startWorker();
const stopHeart = heartbeat("Worker");
const stopMail = poll(async () => {
  for (let i = 0; i < 10; i++) if (!(await deliver())) break;
}, 1000);
for (const sig of ["SIGINT", "SIGTERM"])
  process.once(sig, async () => {
    await stopMail();
    await w.close();
    await stopHeart();
    await close();
  });

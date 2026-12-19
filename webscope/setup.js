import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
const secret = randomBytes(24).toString("hex");
try {
  writeFileSync(
    ".env",
    "ADMIN_EMAIL=admin@example.test\nADMIN_PASSWORD=" + secret + "\n",
    { flag: "wx", mode: 0o600 },
  );
  console.log(
    "Local credentials created in .env. Open it privately to sign in.",
  );
} catch (e) {
  if (e.code !== "EEXIST") throw e;
  console.log("Preserved existing .env");
}

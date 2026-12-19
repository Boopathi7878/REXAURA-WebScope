import { fixture, until, finish } from "./context.js";
import assert from "node:assert/strict";
import { SMTPServer } from "smtp-server";
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { col, provision, origin, jobs, heartbeat } from "../server/db.js";
import { startWorker, dispatch, commit, deliver } from "../server/engine.js";
import { token, id } from "../server/core.js";
import app from "../server/app.js";
const pw = token(),
  email = "ops@example.test",
  org = await provision(email, pw);
const api = app.listen(18808, "127.0.0.1");
const messages = [];
const mail = new SMTPServer({
  authOptional: true,
  disabledCommands: ["STARTTLS", "AUTH"],
  onData(stream, session, cb) {
    let data = "";
    stream.on("data", (b) => (data += b));
    stream.on("end", () => {
      messages.push(data);
      cb();
    });
  },
});
mail.listen(18809, "127.0.0.1");
const site = await fixture();
let worker, browser;
const session = () => {
  let cookie = "";
  return async (
    path,
    body,
    status = 200,
    method = body ? "POST" : "GET",
    host = origin,
  ) => {
    const response = await fetch(origin + "/api/v1" + path, {
      method,
      headers: { cookie, origin: host, "content-type": "application/json" },
      body: body && JSON.stringify(body),
    });
    if (response.headers.has("set-cookie"))
      cookie = response.headers.get("set-cookie").split(";")[0];
    if (response.status !== status)
      throw Error(
        path +
          " returned " +
          response.status +
          " " +
          (await response.text()).slice(0, 160),
      );
    if (response.headers.get("content-type").includes("pdf"))
      return Buffer.from(await response.arrayBuffer());
    return (await response.json()).data;
  };
};
const a = session(),
  b = session(),
  c = session();
try {
  await a("/me", null, 401);
  await a(
    "/auth/login",
    { email, password: pw },
    403,
    "POST",
    "https://untrusted.example",
  );
  await a("/auth/login", { email, password: pw });
  await a("/settings/email", { notify: "oncall@example.test" });
  const client = await a("/clients", { name: "North" });
  const other = await a("/clients", { name: "South" });
  const u = await a("/users", {
    email: "viewer@example.test",
    password: pw,
    role: "Client",
    clientId: other._id,
  });
  await b("/auth/login", { email: "viewer@example.test", password: pw });
  await provision("another@example.test", pw, "Second org");
  await c("/auth/login", { email: "another@example.test", password: pw });
  const spec = {
    name: "Storefront",
    url: "https://store.example.test/",
    clientId: client._id,
    watchChanges: true,
  };
  await a("/monitors", { ...spec, url: "http://localhost/" }, 400);
  const m = await a("/monitors", spec);
  await a("/monitors", spec, 409);
  await b("/monitors", spec, 403);
  const path = "/monitors/" + m._id;
  for (const f of [b, c]) {
    assert.equal((await f("/monitors")).length, 0);
    await f(path, null, 404);
    await f(path + "/report.pdf", null, 404);
  }
  console.log(
    "PASS login, origin checks, authorization, tenant and client isolation",
  );
  site.set(503);
  worker = startWorker(site.transport);
  const check = async (n) => {
    if (n > 1) await a(path + "/actions", { action: "Check now" });
    await Promise.all([dispatch(), dispatch()]);
    await until(
      async () =>
        (await col("results").countDocuments({ monitor: m._id })) === n,
    );
  };
  await check(1);
  await check(2);
  assert.equal((await a("/incidents")).length, 0);
  await check(3);
  await check(4);
  assert.equal((await a("/incidents")).length, 1);
  assert.equal((await b("/incidents")).length, 0);
  assert.equal((await c("/events")).length, 0);
  assert.equal((await a("/events")).length, 1);
  await deliver();
  assert.equal(messages.length, 1);
  assert.equal((await a("/mail"))[0].status, "Sent");
  console.log(
    "PASS competing schedulers, failure threshold, deduplication and local SMTP delivery",
  );
  const incident = (await a("/incidents"))[0];
  await a("/incidents/" + incident._id, {
    action: "Acknowledge",
    note: "Looking into it",
  });
  assert.equal((await a("/incidents"))[0].status, "Acknowledged");
  await worker.close();
  worker = null;
  site.set(200);
  await a(path + "/actions", { action: "Check now" });
  await dispatch();
  assert.equal(await jobs.getWaitingCount(), 1);
  worker = startWorker(site.transport);
  await until(async () => {
    await dispatch();
    return (await col("results").countDocuments({ monitor: m._id })) === 5;
  });
  assert.equal((await a(path)).health, "Recovering");
  await check(6);
  assert.equal((await a(path)).health, "Healthy");
  assert.equal((await a("/incidents"))[0].open, false);
  await a("/settings/email", { notify: null });
  await deliver();
  assert.equal(messages.length, 1);
  assert.equal((await a("/mail"))[0].status, "Skipped");
  await a(path + "/actions", { action: "Mute 1h" });
  site.set(500);
  await check(7);
  assert.equal((await a("/overview")).checks, 6);
  const file = await a(path + "/report.pdf");
  assert.equal(file.subarray(0, 4).toString(), "%PDF");
  mkdirSync("test-output", { recursive: true });
  const { writeFileSync } = await import("node:fs");
  writeFileSync("test-output/report.pdf", file);
  await a(path + "/actions", { action: "End maintenance" });
  await worker.close();
  worker = null;
  await dispatch();
  const stale = await col("monitors").findOne({ _id: m._id });
  await a(path + "/actions", { action: "Pause" });
  assert.equal(
    await commit(stale, { outcome: "Pass", at: new Date(), ms: 1 }),
    false,
  );
  await a(path + "/actions", { action: "Resume" });
  await dispatch();
  const current = await col("monitors").findOne({ _id: m._id });
  const results = await Promise.all(
    [1, 2].map(() =>
      commit(current, {
        outcome: "Pass",
        at: new Date(),
        status: 200,
        ms: 127,
      }),
    ),
  );
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal((await a(path + "/results")).length, 8);
  const overdue = new Date(Date.now() - 120000);
  await col("monitors").updateOne(
    { _id: m._id },
    { $set: { scheduled: overdue } },
  );
  assert.equal((await a("/overview")).states.Overdue, 1);
  assert.equal((await a(path)).display, "Overdue");
  await col("monitors").updateOne(
    { _id: m._id },
    { $set: { scheduled: new Date(Date.now() + 60000) } },
  );
  await a("/users/" + u._id, {}, 200, "DELETE");
  await b("/me", null, 401);
  console.log(
    "PASS restart with pending work, recovery, maintenance, disabled delivery, report, stale and duplicate writes, revocation",
  );
  // Optional illustration only. This historical fixture does not participate in monitoring tests.
  if (process.env.SCREENSHOT_HISTORY === "1") {
    const now = Math.floor(Date.now() / 3600000) * 3600000;
    await col("hourly").insertMany(
      [
        130, 147, 138, 159, 176, 148, 119, 113, 108, 126, 156, 172, 164, 218,
        198, 239, 182, 171, 183, 135, 149, 152, 128,
      ].map((ms, i) => ({
        _id: id(),
        org,
        clientId: client._id,
        monitor: m._id,
        hour: new Date(now - (23 - i) * 3600000),
        total: 60,
        passed: 60,
        ms: ms * 60,
      })),
    );
  }
  if (process.env.SKIP_BROWSER !== "1") {
    browser = await chromium.launch({
      executablePath: process.env.CHROME || undefined,
      headless: true,
    });
    const page = await browser.newPage({
      viewport: { width: 1440, height: 960 },
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error" && !m.text().includes("401"))
        errors.push(m.text().slice(0, 140));
    });
    await page.goto(origin);
    await page.getByLabel("Email address").waitFor();
    await page.screenshot({ path: "test-output/login.png" });
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(pw);
    await page.getByText("Sign in", { exact: true }).click();
    await page.getByText("Storefront").first().waitFor();
    await page.getByText("Add monitor").click();
    await page.getByLabel("Monitor name").fill("Checkout API");
    await page
      .getByLabel("Public URL")
      .fill("https://checkout.example.test/health");
    await page.getByRole("combobox", { name: "Type" }).selectOption("API");
    await page.getByText("Create monitor").click();
    await page.getByText("Checkout API").first().waitFor();
    await page.getByText("Checkout API").first().click();
    await page.getByText("Pause", { exact: true }).click();
    await page.getByText("Paused", { exact: true }).first().waitFor();
    await page.waitForTimeout(2600);
    await page.screenshot({ path: "test-output/overview.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.screenshot({ path: "test-output/mobile.png", fullPage: true });
    await page.getByLabel("Open menu").click();
    await page.getByRole("button", { name: "System", exact: true }).click();
    await page.getByText("Active processes").waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "PASS Chromium login, monitor creation, pause, mobile viewport and navigation",
    );
  }
} finally {
  await browser?.close();
  await worker?.close();
  api.close();
  api.closeAllConnections();
  mail.close();
  site.stop();
  await finish();
}

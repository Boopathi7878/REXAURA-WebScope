# REXAURA WebScope 0.1

A working internal monitoring pilot for 1,000 public targets on a one-minute schedule. This repository implements the core monitoring cycle from the November 2026 WebScope specification. Read [release scope](docs/SCOPE.md) before evaluating it against the full specification.

## Run on Windows 11

Use Docker Desktop in Linux container mode with Compose v2. Extract the ZIP, open the webscope folder in VS Code and open a PowerShell terminal there. The credential generator only needs Node.js 22 or later. Docker builds the app with Node.js 24. A native development installation requires Node.js 24.

1. Start Docker Desktop.
2. Run these commands in the extracted folder.

```powershell
node setup.js
docker compose up --build --detach
docker compose ps
```

3. Open [WebScope](http://localhost:8080) using the exact hostname localhost. Open .env privately in VS Code for ADMIN_EMAIL and ADMIN_PASSWORD. The script preserves existing credentials. Changing the file does not rotate an existing account password.
4. Check **System**. Expect one scheduler and one worker. The initialization containers exit successfully after setup. If startup stalls, run `docker compose logs --tail 80 mongo configure-rs init-db api scheduler worker`.
5. In **Delivery**, enter a test recipient and choose **Test & save**. The local configuration catches email at [Mailpit](http://localhost:8025). No external email account is connected.
6. Choose **Add monitor**. Enter a public HTTP or HTTPS URL you own or are authorized to check. Use a lightweight public health endpoint. The default is GET, HTTP 200, every 60 seconds, 10-second timeout, three failures to open and two passes to recover. Keep passwords, personal information and secrets out of URLs, names, notes and assertions.
7. Close the browser, leave Docker running for several minutes, then reopen the monitor. Inspect the check history and download its PDF. For an outage drill, use a controlled staging endpoint that you can switch between HTTP 200 and 503.

To stop the pilot while retaining data, run `docker compose down`. Restart with `docker compose up --detach`. Monitoring stops when the computer sleeps, shuts down or loses connectivity. For two worker processes use `docker compose up --detach --scale worker=2`. Observe queue pressure before adding capacity.

The optional Start-WebScope.ps1 runs the first two commands. Do not share .env or a folder containing live credentials. The Compose stack is intended for isolated local development. MongoDB and Redis are single instances without authentication on the private Compose network. Only the web console and local mail viewer publish loopback ports. Do not publish this stack as a public service.

## Develop without Docker

Use a dedicated MongoDB replica set and Redis instance. Multi-document transactions require a replica set. In .env, provide ADMIN_EMAIL and ADMIN_PASSWORD, then add MONGODB_URI, REDIS_URL and APP_ORIGIN. The database name belongs in the URI. The default origin is http://localhost:8080. Run `npm ci`, `npm run build` and `npm run init`. Run `npm start`, `npm run scheduler` and `npm run worker` in three separate terminals. Run commands from the project root. For native SMTP use SMTP_HOST, SMTP_PORT, SMTP_FROM and optionally SMTP_USER and SMTP_PASSWORD. External SMTP requires TLS. Keep secrets outside source control.

## Verify

- Run `npm ci` and `npm test` for isolated checks.
- Test-WebScope.ps1 builds the UI, installs a test browser, runs the isolated tests, starts disposable test services, exercises the application and runs a three-minute mixed load test. It removes only the disposable Compose project volumes. Use a fresh PowerShell terminal on a development machine.
- For manual reproduction and benchmark limits see [verification notes](docs/VERIFICATION.md). For operations see [architecture and operations](docs/OPERATIONS.md).

## Find the code

| Location | Responsibility |
| --- | --- |
| ui/main.jsx and ui/style.css | Dashboard, monitor editor, incidents, access, delivery, and system status |
| server/app.js and server/api.js | Authenticated REST API, permissions, validation, reports and static assets |
| server/core.js | Monitor settings, incident state transitions, hashing and authorization helpers |
| server/db.js and server/init.js | Database, indexes, transactions, sessions and initial organization |
| server/probe.js | Address policy, DNS pinning, HTTP and TLS checks, assertions and HTML analysis |
| server/engine.js | Scheduling leases, workers, transactional results, event log and SMTP outbox |
| server/scheduler.js and server/worker.js | Independent long-running processes |
| test/ | Unit, native HTTP, integration, browser and load tests |
| docs/ | Operating limits, acceptance checklist and test evidence |

Screenshots in docs/preview use synthetic test history. Fresh installations start empty.

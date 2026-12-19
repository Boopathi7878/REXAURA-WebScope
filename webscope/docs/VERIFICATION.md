docker compose up --build -d
# Verification record · 19 December 2026

## Results

The application was tested in a Linux development environment with Node.js 24.24.0, MongoDB 7.0.26 as a single-node replica set, Redis 7.4.7 and Chromium 158. The test environment used local services and synthetic targets. No real customer sites, mail recipients or production accounts were involved.

| Check | Observed outcome |
| --- | --- |
| Clean npm install and Vite production build | Passed. Vite warned about client directives in the icon package. The built UI ran in Chromium. |
| Unit and native transport tests | 19 passed, 0 failed, 0 skipped. Includes local HTTP and TLS, certificate hostname mismatch, expiry extraction, DNS address filtering and redirect handling. The TLS test uses a temporary test-only certificate and skips when the OpenSSL CLI is absent. |
| Authentication and scope | Unauthenticated reads, incorrect origins, cross-organization and cross-client reads, unauthorized writes and access after revocation rejected. |
| Incident lifecycle | Repeated HTTP 503 responses opened a single incident. Recovery required two passing checks. A worker processed queued work after restart. A stale result was rejected and racing duplicate commits persisted once. |
| Email and reporting | One message reached an isolated SMTP receiver. The next queued message was skipped after disabling email. A generated PDF was read back and contained six eligible samples, two passes and a 33.33% pass rate. |
| Browser tests | Desktop and 390 px mobile layout, sign-in, create API monitor, pause and system navigation passed. Screenshots in preview contain test fixtures, including 23 illustrative hourly aggregates. |
| Independent process smoke test | API, scheduler and worker started separately and registered heartbeats. A reserved invalid name produced an unknown result without the dashboard open. |
| Dependency audit | npm audit --omit=dev reported zero known vulnerabilities for the lockfile at test time. This is a dependency check only. |
| Compose, CI and Windows scripts | YAML files parsed. Docker, Windows and GitHub Actions were unavailable for end-to-end execution. |

## One-minute workload

All 1,000 monitor records were due together, repeated on a real 60-second schedule for three rounds per profile. A worker with 32 slots processed the BullMQ jobs. The scheduler and worker used separate loops in the same Node.js process for the benchmark. MongoDB, Redis and a local HTTP fixture were real. A test-only transport used one loopback service for 1,000 different logical hostnames. The worker still ran content checks, persisted results and hourly summaries and evaluated incident thresholds.

| Profile | Round | Unique monitors | 95% of results by | Last result by |
| --- | ---: | ---: | ---: | ---: |
| 750 ms responses | 1 | 1,000 | 23.651 s | 24.895 s |
| 750 ms responses | 2 | 1,000 | 23.979 s | 25.301 s |
| 750 ms responses | 3 | 1,000 | 23.868 s | 25.223 s |
| Mixed delays and failures | 1 | 1,000 | 15.403 s | 18.372 s |
| Mixed delays and failures | 2 | 1,000 | 15.364 s | 18.325 s |
| Mixed delays and failures | 3 | 1,000 | 15.498 s | 18.445 s |

The constant-delay run had 3,000 passes. The mixed profile used 850 responses at 300 ms, 100 at 1,000 ms and 50 at 3,000 ms each round. Ten targets returned HTTP 503 on every round. Across 3,000 attempts this produced 2,970 passes, 30 expected failures and 10 incidents. Both profiles recorded zero failed queue jobs. Measurements use the probe completion timestamp relative to each scheduled round, not the time taken by an individual request.

These are short controlled runs. They do not establish capacity for 1,000 independent Internet connections, real DNS and TLS handshakes, large pages, extensive timeout periods, prolonged outages, browser-based checks, production SMTP or long-term retention. Benchmark a representative approved staging workload and perform an extended soak and failover exercise before production.

## Reproduce in PowerShell

Use dedicated disposable test services only. The test harness resets the loopback database named webscope_test before each run. Keep unrelated workloads off those ports. The integration test uses loopback ports 18808 through 18810. Test cleanup removes volumes belonging to the separate test Compose project.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd test
npx.cmd playwright install chromium
docker compose -f compose.test.yaml up --wait --detach
$env:TEST_MONGO = "mongodb://127.0.0.1:27019/webscope_test?replicaSet=rs0"
$env:TEST_REDIS = "redis://127.0.0.1:6389"
npm.cmd run integration
$env:CYCLES = "3"
$env:BENCH_MS = "750"
$env:PROFILE = "constant"
npm.cmd run bench
$env:PROFILE = "mixed"
npm.cmd run bench
docker compose -f compose.test.yaml down --volumes
```

CHROME can specify an installed Chromium executable. Set SCREENSHOT_HISTORY to 1 for the illustrative chart in test screenshots. That fixture is confined to the disposable test database.

# Architecture and operations

## End-to-end flow

1. An administrator creates a monitor. MongoDB stores the next scheduled time and a configuration revision. The browser never schedules checks.
2. The scheduler reads up to 250 due records every 250 ms. Each conditional update claims a 90-second lease. A competing scheduler must match both the previous due time and revision. BullMQ receives monitor IDs and lease tokens.
3. Workers validate addresses, pin an approved DNS result to each connection and repeat checks for redirects. They restrict GET to default HTTP(S) ports and enforce a total timeout and 512 KiB response cap. The shared start limit is four requests per hostname per one-second counter window. This is not a per-IP or per-customer quota. Redirect destinations are revalidated, but not separately rate limited.
4. A MongoDB transaction verifies the lease and revision, records evidence, advances the schedule, updates the hourly aggregate and writes incident, event and email records. A stale lease cannot commit. Replayed HTTP requests are still possible, so monitor only read-only endpoints.
5. A separate loop claims queued mail, rechecks the configured recipient and records delivery. Failures retry up to five attempts with increasing delays. A crash after provider acceptance but before the database commit can cause a duplicate delivery. Message IDs are stable. Test with a provider that supports idempotency before promising exactly-once delivery.
6. The UI refreshes every 15 seconds. Results are grouped into the current hour and previous 23 hours. The PDF groups 168 hourly windows by UTC calendar day. Success rate excludes maintenance and unknown results. Response time includes the full measured check including body handling. Missing samples do not count as successful.

## Roles and API

All application endpoints start with /api/v1. Successful responses carry data and optional pagination metadata. Errors return an HTTP status and an error string. A PDF is returned as a download. JSON mutations must include the configured Origin. A random, HTTP-only, SameSite Strict session cookie expires after eight hours. Only the token digest is stored. HTTPS origins use the Secure cookie flag.

| Capability | Routes | Access |
| --- | --- | --- |
| Session | POST /auth/login, POST /auth/logout, GET /me | Own session |
| Summary | GET /overview | Scoped users |
| Targets | GET /monitors, GET /monitors/{id}, GET /monitors/{id}/results, GET /monitors/{id}/report.pdf | Scoped users |
| Management | POST /monitors, PUT /monitors/{id}, POST /monitors/{id}/actions | Admin. Engineer can request Check now |
| Incidents | GET /incidents, GET /events | Scoped users. Support and Client cannot see internal notes |
| Incident updates | POST /incidents/{id} | Engineer or Admin |
| Access | GET and POST /clients, GET and POST /users, DELETE /users/{id} | Admin |
| Email | POST /settings/email, GET /mail | Admin |
| Operations | GET /audit, GET /system | Admin. System counts cover the shared worker fleet |

Lists accept page and size, with size limited to 100. The monitor list accepts q, state and kind. The user editor shows up to 100 clients. Each account belongs to one organization. The initial Admin creates clients before assigning client users. A support or engineering role grants organization-wide visibility. The local administrator must establish an alternate recovery process before permanent use.

## Capacity

At one check per minute, 1,000 monitors produce 16.67 checks per second on average, 1.44 million results a day, 43.2 million results in 30 days and up to 8.784 million hourly documents per 366 days. A hypothetical 1 KiB per raw result alone is about 41.2 GiB before indexes, replication, logs and backups. Measure real stored sizes and compression before purchasing storage. A mean payload of 50 KiB implies about 68.7 GiB of response traffic per day.

Estimate concurrent requests as arrival rate times mean service seconds. At 750 ms, average required concurrency is about 13 before headroom. At a 10-second timeout across the whole fleet, it rises to 167. A single worker with 32 slots would fall behind in that scenario. At least six such workers are needed just for those request slots, before headroom, database, connection, CPU or rate-limit constraints. This is a sizing estimate. It has not been validated for a mass outage.

Use more worker processes for sustained queue growth. Keep MongoDB and Redis near the workers. Instrument the p95 schedule lag, unknown and overdue counts, queue wait time, worker heartbeat age, provider latency, disk utilization, database write time and cache pressure. Use a different monitoring system to alert when WebScope itself stops responding.

## Operational checklist

- **Worker restart.** Check System for recent worker and scheduler heartbeats. Inspect logs with `docker compose logs --tail 100 worker scheduler`. Restart a worker with `docker compose restart worker`. Let pending leases expire before judging a gap. BullMQ retries transient execution failures. Lost queue entries become eligible after the lease. Failed jobs are bounded to the last 2,000. Investigate the root cause and use Check now for a fresh reading instead of replaying old alerts.
- **Uncertain outage.** Compare against a known healthy service from another network. A reachable DNS resolver, correct host time and healthy workers are prerequisites for reliable results. Overdue indicates a scheduled time more than 60 seconds in the past. Unknown means the probe could not make a trustworthy decision. Neither counts as a pass.
- **Planned work.** Mute 1h continues evidence capture without new threshold events. End maintenance resumes normal evaluation. Pause stops future checks and leaves any active incident open. The next normal check after maintenance can record a content change from the pre-maintenance baseline.
- **Mail.** Check SMTP settings, recipient, delivery history and local Mailpit. Test & save verifies the connection. Disable stops future scheduling and skips queued messages for a disabled recipient. A send already accepted by the provider cannot be recalled.
- **Storage and recovery.** Keep encrypted database snapshots and test restoration into a separate network. Restore the MongoDB replica set before enabling workers. Start with SMTP disabled, validate organization and monitor counts, then examine outstanding incidents, overdue leases and queued mail before reconnecting transport. Rebuild Redis from replica backups or allow expired leases to schedule fresh checks. No live backup or disaster recovery drill was performed.
- **Before network deployment.** Use HTTPS, authenticated private MongoDB and Redis deployments with redundancy, secret rotation, monitored backups, externally enforced egress restrictions including cloud metadata blocks, TLS for service connections, explicit quotas and a security review. Do not give workers internal network access. Use a verified external sender. Local mail capture does not exercise any real provider.

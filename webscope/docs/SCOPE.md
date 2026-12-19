# Release scope and acceptance review

This is an internal pilot for REXAURA. No hosting provider, paid service, customer target, DNS change or production credentials have been configured. Public endpoints must be authorized. The browser renders data from the REST API. The worker and scheduler continue with zero users logged in.

| Specification criterion | Delivery in 0.1 |
| --- | --- |
| AC-01 | Create, edit policies, pause, resume and archive monitors. Target identity and client ownership are immutable to protect history. Resolve active incidents before editing or archiving. |
| AC-02–03 | Independent durable schedule and HTTP result history with latency and time. One monitor per target and check type. |
| AC-04–05 | Configurable consecutive failures and passes, one active incident per monitor, acknowledgement, investigation and resolution notes. One region, no independent confirmation or escalation. |
| AC-06 | HTTPS certificate validation, first-hop expiry and one configurable warning threshold. No registrar lookup or multiple expiry milestones yet. |
| AC-07 | Public GET, expected HTTP status, optional required text and a dot-separated JSON path with a scalar expected value. No private API credentials, schema assertions, query strings or custom methods. |
| AC-08 | HTTP elapsed time and basic title, description and H1 checks. Browser performance, field data, multi-page crawling, broken links and SEO reports remain open. |
| AC-09 | Optional normalized HTML text fingerprint and change event. No visual diff, source snapshot, ignore selectors or retained response body. |
| AC-10 | Organization event feed with client filtering and SMTP outbox with retry history. Local email capture tested. Real delivery, per-user read states, quiet hours and recipient routing remain open. |
| AC-11–12 | Only SMTP is connected. Optional providers have no sending path. The adapter catalog and settings for chat, push, SMS and webhook providers remain open. |
| AC-13 | Admin, Engineer, Support and Client roles. Client access is scoped to a single client. No platform-wide super-admin interface, client branding or multi-organization membership. |
| AC-14 | Tests for tenant isolation, client isolation, private address rejection, redirect policy and DNS answer validation. Independent security review and infrastructure egress enforcement remain open. |
| AC-15 | Pending queue work survives a worker restart, stale writes are discarded, workers and failed job counts appear in System. No per-job replay UI yet. |
| AC-16 | Per-monitor PDF covering the last 168 hourly windows, grouped by UTC day. Scheduled branded reports and archival storage remain open. |
| AC-17 | AI is absent. A future assistant must be read-only, reference authorized evidence and label estimates. |
| AC-18 | Local run guide, scripts, tests, CI definition and operational notes supplied. Production deployment, restore drill, full OpenAPI contract and handover remain open. |

## Other work before wider use

- Add MFA, password recovery, user-managed password rotation, per-organization quotas, audit retention controls and a dedicated secret manager.
- Test provider failure, large-scale outages, clock skew, database failover, sustained load and backup recovery. Add independent probes and a control target to distinguish local network problems from upstream failures.
- Introduce browser checks in a dedicated sandbox and queue. Keep agent-based infrastructure, WordPress, backup and deployment integrations disabled until authorized access exists.
- Decide hosting region, live notification sender, DNS registration provider, retention, reporting brand and external portal launch date. No service-level commitment follows from a short local test.

## Defaults to review

The planning target is 1,000 distinct sites per minute. This pilot uses one logical probe region, 32 in-flight checks per worker, 30 days of raw results, 366 days of hourly aggregates and a single internal email recipient per organization. Maintenance starts immediately and lasts one hour unless ended early. Organization owners should approve retention and alert rules before any customer enrollment.

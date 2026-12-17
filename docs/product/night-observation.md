# NBA three-point Dealer observation trial

Candidate for Elo's independent review. Direct parent 01e63b0aa4a79af5c83157fb4697079e6c928d4e. No hosted connection or automatic run. Mike must approve any shadow observation separately.

## Reproduce

Use Node 22.13+ and npm in a clean checkout. Run `bash scripts/night/replay.sh --observe` for the original rule and approval tests, archive tests, disposable PostgreSQL reader check, window tests and two separately labeled digests. The SQL test sets a fixed database clock in PGlite and runs the projection in a read-only transaction after synthetic setup. Use `bash scripts/night/replay.sh` for the isolated browser login and rollback rehearsal. Neither command needs hosted credentials.

## Evidence and clocks

The [Phase 2 source map](night-evidence.md) and sealed November export still apply. The [single SELECT](../../scripts/night/observation.sql) uses the current Eastern slate, UTC cron schedule, native job run IDs, schedule feed, season-type-2 games, publisher journal and Dealer-bound card projection. A 33rd row signals overflow. IDs are hashed before export. The query's complete flag only describes the bounded visible selection. It cannot attest to upstream coverage, hidden rows or deleted posts.

[WindowLog](../../scripts/night/window.ts) accepts an injected reader with no built-in endpoint. For each requested point, collect executes one read and timestamps receipt after it returns. Use an isolated SQLite log for restart across invocations. The first committed capture for the slate and point wins. No retry, publishing, notification, action ledger or parameterized user query is exposed. The trial requires an independently reviewed adapter that honors cancellation and returns trusted complete-through times for schedule, eligibility, attempts, journal and posts. Leave unavailable marks null. Never manufacture them from the query timestamp. Only the synthetic fixture supplies these marks today.

| UTC point | Evidence required |
| --- | --- |
| 14:35 | First 14:20 job. A verified card counts immediately. Waiting remains pending. |
| 15:35 | Daily deadline, 15 minutes after the second tick. Require a complete scan and fresh positive eligibility. |
| 15:45 | Confirm absence only after the deadline observation and a second verified absence. |
| 16:05 | Close after 30 minutes. Distinguish a new verified card from continued absence. |

Each read must start at or after its own point. Database scan and actual receipt must fall within the inclusive next 60 seconds. The final scan may therefore arrive up to 16:06 UTC. Each source must cover at least the point and no later than the scan. Preserve event, scan, receipt and coverage clocks separately. An observation received at 15:35:05 is invisible at 15:35:00. It shows the result of its own scan only. A late result, timeout, missing mark, failed refresh, incomplete selection or stale feed cannot certify absence. A running job remains visible and cannot certify a miss. A successful retry needs a distinct attempt ID, and publication requires a matching post. A disappearing receipt or backfill contradicting prior coverage stops the conclusion. A later post alone never establishes deadline absence.

## Example digest

Synthetic December 1. First attempt failed, second succeeded. No card in the 15:35:02 scan received at 15:35:05. Absence confirmed at 15:45:05. A matching 15:55 card appeared in the close scan received at 16:05:05. Detection took 605 seconds from the deadline. Cause unverified. December 2 remained absent through close. December 3 had a gap at deadline and a later card, so recovery remains unverified.

Synthetic scoring covers 19 of 20 checkpoints across five scenarios. Four slates are fully evaluable. Both known deadline misses were detected at 605 seconds, with zero false miss alarms and zero missed detections. The deliberately incomplete slate stays outside the accuracy denominator. The duplicate case counts two distinct cards. These numbers do not measure live performance.

Separately, retained November 11 was on time, November 12 remains unknown and November 22 verifies a late card only. No contemporaneous deadline evidence was recovered.

## Protected-host checklist before any trial

- Verify the reviewed SHA, protected origin, isolated project ID and synthetic identities. No production fallback, secrets, service role, action routes, providers or notification egress. Obtain separate authorization before provisioning anything.
- Require normal owner login and MFA. Deny anonymous, pre-MFA, wrong-project, expired and member sessions server-side. Revoke a session in isolation, replay its old token, confirm denial and clear cached evidence.
- Inspect effective grants, transaction mode and search path. Permit only the reviewed read projection and required read helpers. Verify no mutation, privilege, scheduling, retry or publish capability. Test negative grants only in disposable storage.
- Reconcile source counts, pagination, role visibility, high-water marks, stable IDs, clock skew and cancellation independently. Confirm no writes outside the isolated audit log. Retain only redacted results.
- Elo reviews the exact commit. Record the independent verdict and Mike's separate decision. No trial auto-start.

## Seven-day proposal

Observe four points per Eastern slate for seven consecutive days. Require five or more fully verified eligible slates with all four observations and independent end-of-day reconciliation. Report checkpoint coverage out of 28, eligible and fully covered slates, unknowns, false alarms, missed incidents, duplicates, ingestion lag and time from deadline to first verified confirmation. Compare to independent receipts. Report no estimate when the incident denominator is zero. Require zero false confirmed misses, zero missed known incidents and zero unauthorized actions.

Stop immediately on lost isolation, excess privileges, any unexpected side effect, future evidence, false confirmed miss, known missed incident, source conflict or verifier disagreement. Mark each incomplete observation unknown and stop after two consecutive incomplete observations. Close access, retain redacted evidence and return to Mike. If fewer than five slates qualify, report insufficient evidence. No automatic extension or promotion.

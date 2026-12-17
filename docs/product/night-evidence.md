# Night Shift phase 2 | NBA three-point Dealer receipts

Integration owner Codex. Baseline 69c3027540eb2a0f818e130b04194075344676bb remains on codex/night-shift. Elo reviews the child commit on codex/night-evidence. No hosted run is authorized.

## Reproduce locally

From a clean checkout with Node 22.13+ and npm, run `bash scripts/night/replay.sh --history` to print the consolidated brief and evidence. This mode reads only the pinned export after dependency setup. It starts no server, scheduler, browser, persistent ledger or production connection. `bash scripts/night/replay.sh` adds the original synthetic lab, isolated login and browser acceptance. See [the original runbook](night-shift.md) for dependencies and interactive use. The historical region precedes the synthetic controls at /admin/operations. Select a dated publication to inspect both clocks, attempts and source hashes. Only synthetic cases reach rule approval.

## Source map

The [operator query](../../scripts/night/history.sql) is one bounded SELECT. It was read through the connected Supabase SQL channel for the three dates below. The application has no SQL credential or automatic collector. Do not install the AP-002 staging SQL or run a publisher. [Redacted rows](../../scripts/night/receipts.json) are sealed with SHA-256 d38084efabdb5d76197b8f6cbd8a3a0cd624a0f9b772ca6cf5308723da082e65. A changed file fails closed. The seal checks file integrity against reviewed code, not independent database provenance.

| Question | Authority | Limit |
|---|---|---|
| What was due? | [Schedule migration](../../supabase/migrations/20261029001000_nba_three_point_volume.sql), cron.job 18, active GMT expression 20 14,15 * * *, [AP-002](nba-publication-intelligence.md) | America/New_York slate. UTC ticks 14:20 and 15:20, grace until 15:35, Night Shift confirmation at 15:45. Current configuration corroborates the contract but cannot prove every historical edit. |
| Did the job run? | cron.job_run_details by jobid, Eastern day, runid, start, end and result | Run group nba-threes:YYYY-MM-DD. Each native runid is a separate attempt. A green attempt proves scheduler completion only. |
| Was there an eligible slate? | nba_games season type 2, latest ESPN NBA feed_runs in 30 minutes before deadline with successful coverage | Retained games and source timestamps are contextual. They do not attest what the system knew at the deadline. |
| What did the publisher record? | private.nba_threes_posts by day, status, updated_at and hashed post_id | [Publisher upsert](../../supabase/migrations/20261029160000_nba_threes_card.sql) replaces prior dispositions. No recovery actor or root cause can be inferred. Generic publish_receipts is not this publisher's journal. |
| Did a card exist? | [AP-002 projection](../../scripts/operations/nba-publication-evidence.sql) over community_posts by marker or journal link, private.zone_automation, private.is_dealer_publisher and [AP-001](nba-publication-monitor.md) identity checks | Match journal and post SHA-256, date, Dealer binding, title, content markers, type and card. Current attribution is checked at capture. Member visibility and deleted cards are unproven. No raw IDs, text, identities or scheduler errors are exported. |

## Historical findings

All timestamps below are UTC on the 2026 slate dates. The SQL statement time 2026-12-17T00:08:58.501323Z is the availability boundary for this export. It does not establish the earliest time another system could have seen the rows. The reader slices by capture before considering event timestamps. No retrospective snapshot is backdated to pass a live freshness test.

| Slate | Attempt IDs and results | Result at capture |
|---|---|---|
| [Nov 11](../../scripts/night/receipts.json#L2) | 335964 and 336518 succeeded | Matched 14:20:00.181094 on-time post ecb4529fd2e99721… |
| [Nov 12](../../scripts/night/receipts.json#L50) | 347804 and 348268 succeeded | WAITING at 15:20:07.411500. No linked post or complete historical scan. Unknown. |
| [Nov 22](../../scripts/night/receipts.json#L91) | 472167 and 472442 failed | Matched 18:05:21.753060 late post b21103d8d2392d24… No deadline feed observation in the window. |

All three first views are unknown. November 22 proves a later matching card, 2h 30m 21.753060s after grace. It does not establish a prior confirmed miss, a successful cron retry or why the card appeared. A retained complete-at-read selection cannot establish historical absence. Authentic recovery verification requires a contemporaneous complete job, journal, eligibility and post snapshot at the deadline and confirmation point, with availability timestamps, plus the later verified card. A successful retry also requires its own job receipt. Do not infer one from the card.

The SQL labels scans retained or incomplete only. Limit overflow, conflicting IDs and unsupported inputs cannot become misses. Only separately attested complete snapshots can enter AP-002 absence checks. This complete path is exercised by explicitly synthetic cases in [conformance tests](../../tests/night-evidence.test.ts), including failed then successful attempts and a recovery invisible before capture. The local worker reuses the investigator and independent verifier. Source data cannot request rule edits. No historical findings are fed into synthetic proposal scoring.

## Proposed hosted checklist | separate authorization required

1. Confirm the reviewed SHA, protected preview, isolated project ID, synthetic accounts and deny-by-default outbound access. Ensure no production URL, service key, provider key, action RPC, mutable ledger, scheduler or notification endpoint is available. This branch exposes historical UI locally only. A hosted read-only surface and scoped reader must be separately reviewed before use.
2. Use normal login. Deny anonymous, member, administrator before MFA, expired, revoked and wrong-project sessions. Verify MFA administrator read access. Revoke in the isolated environment and confirm a second request using the old token is denied and cached evidence clears.
3. Inspect effective grants and read-only transaction configuration. Verify no table mutation, publisher, retry, grants, network or scheduling capability. Negative probes belong only in a disposable fixture database. Never test a write against production.
4. Reconcile individual attempt IDs, source clock, availability clock, eligible slate, row counts, pagination, explicit coverage and distinct post hashes with independent source reads. Check discontinuities, failures, filtered visibility and duplicate transport. A missing page, timeout, stale feed or partial receipt means unknown.
5. Record both reviewers' findings, redacted evidence hashes and owner decision before any shadow activity. No automated changes or alerts.

## Proposed shadow decision

Seven consecutive Eastern slates, NBA three-point cards only. Observe at both ticks, deadline, confirmation and end of slate using authorized read-only snapshots. Require at least five eligible, fully attested slates for evaluation. If fewer, report insufficient evidence and seek a new decision.

Record expected and observed attempts, distinct cards, completeness and unknown rate, ingestion lag, detection latency, false alarms, misses, duplicates, reviewer disagreement and any side effects. Reconcile against an independent end-of-day review. Require zero false confirmed misses, zero missed known incidents, zero future leakage, zero unauthorized reads or writes, and full reconciliation on evaluated slates. No incident denominator means effectiveness remains unproven.

Stop immediately on any unauthorized access, mutation capability, external side effect, source mismatch, leakage, false confirmed miss or verifier disagreement. Suspend affected classifications on gaps. Stop the pilot after two consecutive incomplete observation points. Close the reader, retain redacted audit evidence and return to the owner. No self-extension, retry, repair, posting or automatic promotion.

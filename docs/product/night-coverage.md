# NBA three-point Dealer coverage review

Hold the hosted trial. Elo can review the isolated implementation. Mike must separately authorize setup and then the observation dates. The current approved readers cannot establish complete coverage of any of the five sources. No production reader, service credentials, hosted key, scheduled task or mutable publisher is connected.

## Reproduce

Use a clean checkout with Node 22.13+ and npm. Run `bash scripts/night/replay.sh --trial`. It runs the unchanged Phase 3 replay, the original approval and rollback tests, then independent coverage checks and the disposable seven-day exercise. For browser acceptance use `bash scripts/night/replay.sh`. The local audit is SQLite. The SQL projection test uses disposable PostgreSQL with a fixed clock. No trial command reads a live project.

The retained November export verifies an on-time card on Nov 11, unknown on Nov 12 and a late card on Nov 22. No retained deadline receipts prove a recovery. See the [archive map](night-evidence.md). The [Phase 3 exercise](night-observation.md) and the Phase 4 week are separate synthetic populations. No approved real trial receipts have been collected.

## Source decisions and minimum missing evidence

[The fixed SELECT](../../scripts/night/observation.sql) reuses the [AP-002 projection](../../scripts/operations/nba-publication-evidence.sql) and AP-001 binding. Its complete flag describes a bounded result. A healthy query, a successful job, a query clock or an empty page cannot supply a source watermark.

| Source | What the approved path proves | Required before treating it as complete |
| --- | --- | --- |
| Schedule | [Installed job definition](../../supabase/migrations/20261029001000_nba_three_point_volume.sql) and current cron.job identify the GMT ticks | Cron owner must supply effective configuration history covering the slate, including edits, suspension and replacement IDs. |
| Eligibility | nba_games and feed_runs show stored season-type-2 games and latest feed freshness. [AP-002](nba-publication-intelligence.md) lacks per-slate completeness. | Ingestion owner must attest full Eastern slate reconciliation against the upstream game inventory, including changes and empty results. |
| Attempts | cron.job_run_details supplies retained native attempts and state changes. | Scheduler owner must certify a retention-safe, gap-free sequence for this job including in-flight attempts and explicitly empty intervals. |
| Journal | [Daily upsert](../../supabase/migrations/20261029160000_nba_threes_card.sql) supplies latest disposition only. | Publisher owner must supply immutable disposition history through each point, including overwritten states and linkage to attempts. |
| Dealer posts | A bound ID, card markers, author and timestamp establish a stored publication. The journal FK can clear on delete. | Zone owner must attest the complete unfiltered card history, including suppression and deletion records. Any filtered or deleted result stays unknown in this version. |

Each row remains **unknown for completeness**. Request existing source-owned receipts before considering any new instrumentation. No migration or grant is authorized. A signed statement is useful only after independent review of its issuer, source inventory and retention guarantees.

[Member blocks and read policies](../../supabase/migrations/20261014041536_launch_safety_controls.sql) and [session and entitlement checks](../../src/lib/stage-consumer-reader.ts) can change visibility. The adapter reports a stored card separately and always leaves member visibility unverified. Proving visibility for one synthetic member requires a separate authorized feed read under that exact session. It would not prove universal delivery. Members must always be denied access to the observation console.

## Adapter and verifier

- [Trial](../../scripts/night/trial.ts) accepts only a fixed projection, a separate original-receipt reader and boundary checks. A future trusted host must derive those checks from effective privileges and isolation. Never accept them from a browser. The approved lane accepts no synthetic trust anchors.
- [Source validation](../../scripts/night/proof.ts) requires one independently signed manifest per source. In the lab each authority uses a distinct disposable Ed25519 key. Bind contract, Eastern date, job ID, UTC point, database scan, through-time, full count, single-page completeness, filtering, deletion and projection digest. The lab models a trusted issuer. It cannot attest real history. Reject pagination, overflow above 32, missing marks or stale coverage. The approved lane needs a reviewed change to pin real issuers and immutable snapshots.
- [Independent reconciliation](../../scripts/night/reconcile.ts) reads original records for the same immutable snapshot separately. It compares concrete schedule, game count and feed time, attempts by native ID, journal, post identities and binding. A missing comparison is unknown. Disagreement halts. Another unpinned query at a different database time is not an independent copy of the same snapshot.
- Preserve source event, scan, through and actual receipt times separately. Require point ≤ through ≤ scan ≤ receipt ≤ point + 60 seconds. Exact endpoints are inclusive. An arrival five seconds after cutoff remains invisible at cutoff. A post after a coverage gap cannot prove earlier absence. The first tick never needs the second. A later backfill contradicting a complete scan stops observation.
- The local audit binds initial day, lane and issuer keys. Resume with the same scope and file. A repeated checkpoint cannot add a second incident. Each operator invocation processes expired gaps before its next read. No invocations means no monitoring. The lab generates ephemeral keys and never exports them.

## Protected acceptance request only

Proposed data project **vq-ap002-validation** (`apwndmcsjxzjxnpxfywo`, `https://apwndmcsjxzjxnpxfywo.supabase.co`). Project identity alone is known. Confirm schema, isolation and synthetic-only inputs before use. Proposed protected origin **https://vq-night-coverage.vercel.app** is unprovisioned and ownership is unverified. Require an owner-controlled dedicated project, protected HTTPS origin, exact deployment SHA, no public aliases and no provider or production egress. Do not use a shared production environment. If Atlas is unavailable, use an access-controlled disposable private runner behind an identity-aware proxy at the same approved origin with identical application authentication, or seek approval for a different exact origin.

1. Mike or his named operator holds the synthetic owner credentials privately and uses ordinary application login and MFA. Elo independently witnesses the exact commit. Deny anonymous, pre-MFA, member, wrong-project and expired sessions server-side. Revoke the owner session and reject reuse of the old token on both reads. Verify cached evidence clears.
2. Require a dedicated read-only role `night_nba_observer` with schema usage and SELECT only on separately reviewed, redacted snapshot and manifest views. Use a distinct `night_nba_verifier` for independent original-receipt views. Neither role exists by virtue of this proposal. No broad table, private schema, service-role or general RPC access. The raw SELECT is a review projection for the source custodian, never a client grant.
3. Check inherited and PUBLIC privileges, role switching, function execution, write paths and egress. Require read-only transactions. In disposable storage prove denial of mutation, publish, retry, notification, scheduling, grant and network capability. Check zero side effects. A hosted surface, issuer pins and an independently permissioned reader require separate review.
4. Compare redacted IDs, counts, coverage, clock skew, cancellation, stale feeds, page truncation, deletion records and restart behavior with independent originals. Record signed evidence and any disagreement. No live reads until Mike authorizes the specific seven dates and source paths.

## Trial limits and scoring

Seven consecutive Eastern days with UTC checks at 14:35, 15:35, 15:45 and 16:05. Require 28 accounted points and at least five eligible slates with four verified observations. Reconcile against independently labeled incidents. Report coverage and unknowns over all 28, false alarms, missed incidents and elapsed seconds from deadline to verified miss or second distinct publication to duplicate detection. Exclude unverified truth from accuracy denominators. No incidents means effectiveness is unproven.

The synthetic week spanning March 8 DST has 27 verified points, one unknown, six fully verified slates, two confirmed misses and one duplicate. Zero false alarms and zero missed incidents. Confirmation took 605 seconds twice. The duplicate took 903 seconds. The filtered deadline on March 8 remains unverified despite the later card.

Stop on lost isolation, unauthorized capability, side effects, contradictory evidence, verifier disagreement or two consecutive incomplete points across day boundaries. The operator also stops on any known false alarm or missed incident. Close reader access, preserve redacted audit evidence and return to Mike. No extension, repair, automatic release or authority to publish follows any result.

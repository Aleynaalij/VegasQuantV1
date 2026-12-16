# Blackbox Night Shift | operator runbook

## Replay from a clean checkout

Use Linux or macOS, Bash, Node 22.13+ (tested on Node 24), npm and Chromium with its OS libraries. Reserve loopback ports 3129 and 54329. Use an empty environment without credentials, local env files or Vercel settings.

```sh
bash scripts/night/replay.sh
```

The command installs missing dependencies using npm and Playwright if needed. For offline replay preinstall the lockfile, Playwright 1.56.1 and Chromium. Set PLAYWRIGHT_EXECUTABLE to the local browser if needed. After setup the replay uses only loopback. Next dev may regenerate next-env.d.ts in a disposable checkout. The test prints the evidence hash, transitions and temporary screenshot directory. It exits nonzero on a failed assertion.

For hands-on review use `bash scripts/night/replay.sh --interactive`. Visit http://127.0.0.1:3129/membership with a fresh local browser profile. Use only the temporary synthetic login printed locally. Return to Membership after sign-in, select Continue with authenticator and enter the current synthetic code. Navigate to /admin/operations. The emulator supports only local password login, a one-use TOTP challenge and revocable 15-minute sessions. Restart for new identities. Never share the terminal output or reuse credentials. No email, live MFA enrollment, real push or provider is needed.

## Owner review

Read the event under Evidence and independent review. Inspect the source snapshot, original job time, Dealer IDs and coverage. Check the review result before looking at the recommendation. The decision journal includes the failed alternative, cohorts, before/after metrics and revision history. An owner may reject a proposal, or approve and then expire it. Resubmitting increments the revision and invalidates the old digest. Approval expires after 15 minutes. Apply changes a local detection rule only. Replay and confirm December 7 moves from pending to missing at the deadline. Rollback, replay and confirm it returns to pending. Inspect the journal for both outcomes. Rejected and rolled-back rules are suppressed for that workspace. Stop with Ctrl-C to discard temporary sessions and storage. SQLite transactions preserve the journal across worker restarts against the same file. A new launcher intentionally creates a new workspace.

## Evidence and limits

The first supported Dealer family is nba-threes-post. The schedule comes from the AP-002 contract for 14:20 and 15:20 UTC, with an America/New_York slate key and a 15-minute grace after the final attempt. The replay baseline adds 10 minutes to confirm absence. This extra delay is an experiment, not a description of the live publisher. The narrower proposal removes only that extra delay when a FAILED journal and a complete empty post scan agree. A successful cron return alone proves nothing. WAITING retains the delay. Exact receipt retries collapse by post ID. Distinct matching cards are duplicates. Ambiguous identity, unsupported schedules, incomplete scans, stale reads and failed refreshes cannot authorize a change. Use fresh evidence after a refresh failure.

A manual replay or five-minute local tick takes an immutable batch. The lead routes duplicates to record reconciliation and other cases to publication verification. These are deterministic read-only functions. A second check recomputes timing, identity and disposition from original rows. No model or raw log can issue an action. A SQLite transaction serializes workers, records versioned events and emits a single consolidated local digest per distinct set of results. The UI shows the latest 40 events. No external delivery exists.

Only verified missing findings with an explicit failure generate candidates, at most two per run. The September training and October holdout fixtures have disjoint dates and fixed labels. Each rule sees identical samples at 0, 5, 10 and 15 minutes after deadline. Misses count absent detections of true misses, false alarms count non-misses flagged even once and latency averages the first detection of detected misses. Require two positives and two controls in each cohort. Any regression or no gain in either blocks the change. This small synthetic experiment cannot measure real-world effectiveness.

## Integration and release boundary

Codex owns codex/night-shift based on main 0392a5c9. The existing Operations queue and MFA gate, Supabase browser SDK, requestUser, sameOrigin, AP-001 monitor and AP-002 evidence schema, schedule and skip logic remain in use. The application mounts the replay panel only in development with the explicit loopback backend. Only the local synthetic server implements the action RPC. There are no production rule, job, publish, permission or account writes.

Open #282–287 cover coordination, durable staging tasks, memory, active sessions, intelligence and dry-run packages. #288 is review and #289 is design. Those branches and the #65 remediation handoff remain separate. This candidate mirrors the version, independent review and digest checks in disposable SQLite without installing their SQL or relying on an unmerged staging stack. The local protocol emulator does not certify Supabase Auth, RLS or hosted MFA.

For hosted review, separately authorize a protected isolated preview pinned to the candidate, verify nonproduction project and egress isolation first, then use synthetic operator MFA to test session revocation, member denial and the existing read-only evidence RPC. Production and hosted builds must have no replay buttons or action RPC. Existing AP-002 snapshots do not attest full receipt coverage for this loop. A future read-only adapter needs reviewed completeness and source provenance before real outcomes can support recommendations. No hosted setup or release is part of this run.

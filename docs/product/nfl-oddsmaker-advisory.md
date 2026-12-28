# NFL Oddsmaker advisory copy (initial observational slice)

Based directly on main e5784455219022b525e9b6fa2e1e8226a6648042, not the
previous enforcement/custody experiment stack. This is a review-only draft.
No production migration, trigger, schedule change, deployment, real
publication, secret, or additional provider request is part of this work.

## Actual producer path

In `scripts/research-board/run.ts`, the existing release object is constructed
as before; an explicitly injected manual server option can copy each exact
candidate immediately before the original `candidate_releases.insert` call.
The scheduler/ordinary CLI and dry run leave this option OFF. No environment
flag automatically activates it. The existing selection, source query,
NFLverse/weather behavior, payload, result handling and writer callback are
unchanged. No additional data read or network source request is introduced by
the observer. The advisory sink is a separate optional RPC invoked by the same
existing producer credential, not independently administered verification.

The best-effort copy waits a maximum 250ms for the sink (abort requested on
timeout); even failure, timeout, invalid response or evaluation failure leaves
the writer callback untouched. A timeout is **unknown custody**, not proof
that a remote transaction did or did not commit. Existing public logs stay
counts-only; explicitly enabled runs report inserted, duplicates, evaluated
HOLD/NOT_EVALUATED, failed, timeout-unknown and invalid-response counts.
No advice changes a publication, selection, price or approval.

Each record captures the exact original candidate and source name-only
identity, quote age, current exact normalized same-upstream book prices and
existing producer scouting/history/opponent context. A changed/missing/
ambiguous/stale quote or adverse/unconfirmed availability is HOLD; other
context is NOT_EVALUATED, never SUPPORT. Freshness is ≤15min, ≤5min within
one hour of kickoff, not the existing publisher's separate rule. Current
producer observations deliberately remain its original narrow SELECT;
observation ID/fingerprint/provider can be absent and are labeled incomplete.
Name-only matching is not stable player ID or independent market evidence.
No raw upstream bytes, new odds calls, forecast claims or wager advice.

## Private storage and acceptance

`scripts/operations/nfl-advisory-copy.sql` is review-only, not a Supabase
migration. A restricted service_role append-only RPC writes private
RLS-enabled table records without exposing a consumer reader. Exact
release/ordinal/selection version deduplicates independently of evaluation
timestamp. Distinct version remains distinct. It rejects permit/independent
verification claims. A record is an **attempted pre-insert copy**, not a
published selection; the original writer can still reject it. No writer
trigger or source mutation, no independent proof, no publication permit.

Tests: exact same-source compare, stale/changed/missing/ambiguous/availability
controls, distinct leaves, callback order/default OFF, copy failure/timeout
and payload/result/error unchanged, private RPC role denial/dedup. Native
PostgreSQL 17 fixture workflow is PR-only, disposable and contains no
production connection. No owner-facing UI or automated reader is added.
A later separately approved manual isolated run would provision the exact
reviewed private sink and invoke the explicit server option; do not run this
against production without exact approval (it intentionally preserves the
normal publication behavior). No source-only deploy makes the advisory live.

## Scope limitation: NBA

The actual NBA research publication RPC is
`private.publish_nba_research_leg` in the existing SQL migration chain, but
its external producer caller is not in main's repository. SQL BEFORE INSERT
trigger observation would occur after the RPC invocation and could add
locking/timeout risk to the writer. Do not bolt that onto production or
pretend it is prepublication advice. NBA (including editorial/Zone and other
sports) remains outside this draft; identify the actual caller/owner and
review the equivalent pre-call best-effort copy separately. NFL manual
official picks are not covered by this research-board-only slice.

This is not automatic independent approval, and cannot be enabled via the
older enforcement or shadow-mode scripts. Production remains unchanged.

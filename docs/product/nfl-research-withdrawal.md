# NFL research board — pregame corrections (draft)

The research-board publisher intentionally never edits a release or repeats an
identity. A game may accumulate earlier research rows across runs, so prior
publication is not a guarantee that a row still belongs on today's shortlist.

This patch provides an append-only withdrawal receipt for an exact gated research
leg. It does not publish a pick, change price/form rules, admit a replacement,
regrade a result, alter the journal, or change any Zone post or notification.
A replacement must independently clear the existing research-board publisher.
If no replacement qualifies, the active board has fewer legs. Never fill a quota.

## Release sequence (NOT authorized by this draft)

1. Review the schema proposal in `scripts/operations/nfl-research-withdrawal-schema.sql`
   against current production DDL, authorization and query plans. It is deliberately
   outside the automatic migrations directory. Generate the actual migration with the
   Supabase CLI after approval; do not merge/deploy the UI before the schema is ready.
2. Test operator and member roles in isolation, including age denial, guest access,
   archived direct links, saved cards, new tail/lay rejection, concurrent operations
   and an active board refresh at 390 and 1440 px. Confirm catalog RPC returns the
   appended status fields; verify records and grading output are unchanged.
3. Apply only the reviewed migration after explicit approval, then deploy the
   compatible reader. No automated withdrawal or publishing job is introduced.

## Operator flow (only after approved schema rollout)

- Read exact current game, kickoff, gate journal, publication keys, official injury
  evidence and current book observations. Match every withdrawal to the exact old
  research leg (not player text or a line alias). Record a concise member-visible
  reason supported by the evidence. Do not include private or sensitive information.
- In one server-origin postgres transaction, insert the reviewed exact keys in
  sorted order with their release/game identifiers and reasons. Preview first,
  compare against the approved list, and reread the resulting receipts before
  commit. No client/service-role insert permission. Repeated IDs are rejected;
  inspect the existing receipt rather than modifying it or retrying past kickoff.
- The guard refuses non-NFL, official, missing, mismatched, expired, settled,
  unjournaled or already-withdrawn legs. The receipt is immutable.
- Run the ordinary publication path for any genuinely eligible new replacements.
  The original record and original shared link remain accessible subject to
  their existing access checks. New tails and lay saves on withdrawn keys are
  refused; existing saved cards and tails remain historical records.
- The active matchup reader excludes withdrawn rows on refresh. Research history
  labels the withdrawal and disables new tail and Gambly actions. The lay catalog
  retains its history, but the withdrawn entry cannot be selected or recovered
  into a new draft.

Rollback: revert the reader only if the active board is intentionally disabled
or still respects withdrawals; do not restore withdrawn rows as current research.
Do not drop or modify the ledger after receipts exist. A new eligible publication
must be reviewed through the existing publisher; a withdrawal cannot be undone by
editing history. Existing saved tickets are not rewritten.

No production migration or withdrawal is performed by this PR.

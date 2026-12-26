# Research board — October 17, 2026

The NFL selection gate blocks every NFL pick until a priced model is approved (R2), and it only
accepts a pick inside the two-hour lock window (R7). Nothing published automatically, so the legs
feed sat empty between manual drops. The research board fills it with a separate, labeled tier.

**What publishes.** `.github/workflows/research-board.yml` runs `scripts/research-board/run.ts` every
hour at :37. A scheduled run publishes only when no board has gone out for 2.5 hours, so the board
refreshes about every three hours, and a run GitHub delays or drops is retried the next hour.
Manual runs always publish. Because GitHub still dropped most scheduled runs, Supabase's own
scheduler (`cron` job `research-board-dispatch`, migration `20261018020000_research_board_timer.sql`)
also starts the workflow every hour at :07 as a `scheduled` run, using a fine-grained GitHub token
the owner stores in Supabase Vault as `github_research_board_token` (this repository only,
Actions: read and write). Without the secret the timer does nothing.
- **Candidate legs.** It reads the week's upcoming NFL games, the latest prop snapshots from all six
  books (observed within the last seven hours), and the nflverse weekly player stats. It then keeps
  the FanDuel "N+" over lines that:
  - are priced -150 to -299;
  - have five or more prior games whose median reaches the target;
  - cleared the target at least five points more often than the price's break-even (R1);
  - pass every automatic rule in `src/lib/leg-rules.ts`;
  - meet a minimum target: 15+ rushing or receiving yards, 150+ passing yards, 3+ receptions. Smaller
    targets (a QB at 5+ rushing yards) miss only on an injury or a fluke and say nothing about the read.
- **Board limits.** One leg per player per game, at most three per game and eight per run. A
  selection already published (research or official) is never repeated.
- **Release shape.** One release per game, expiring at kickoff, titled `Research board · AWAY @ HOME`.
- **Logging.** The job prints counts only, because the repository is public.

**How it is labeled.**
- **Kind.** Candidates carry `research: true` and `analysis_kind: "RESEARCH_BOARD"`, and
  `published_legs.kind` is `RESEARCH`.
- **Cards.** They read "Research board · automated · not an official pick" and state that no
  validated model edge is claimed.
- **Records.** Research legs are graded, price-tracked, line-shopped and alert-eligible like any
  published leg. They have their own "Research board record" on History. They are excluded from
  "Profit at published prices" (SINGLE and PICK_OF_DAY only) and from weekly platform performance
  (QUALITATIVE_EDITORIAL only).

**The database check** (migration `20261017000000_research_board_tier.sql`).
- **Which releases it covers.** A release whose every candidate is a plain research leg skips the
  NFL gate and goes through `private.enforce_research_board` instead. A release with any other leg
  still goes through the full gate.
- **What it checks for each leg:**
  - an upcoming, confirmed NFL game, and a release expiry no later than kickoff;
  - a full-game N+ rushing, receiving, passing or receptions target;
  - a FanDuel price from -150 to -299 that matches a stored FanDuel observation of that exact line,
    observed at most eight hours ago;
  - five or more games with a clear rate at least five points above break-even;
  - why, risk and sources;
  - no repeat of a research or official selection.
- **Identities.** Research identities live in `private.research_identities`. They never reserve an
  official identity, so a later official pick on the same line is not blocked. Each accepted board
  is journaled in `private.nfl_selection_gate_decisions` as `research_board`.

**Official picks are unchanged.** They still require the gate, including an approved model. When a
model is approved, an automated lock-time submitter can use the same data path.

### NFL scouting and kickoff weather
The existing research board job refreshes verified NWS stadium-grid hourly forecasts
within 36 hours of an upcoming confirmed NFL kickoff, including runs skipped by the
board publication throttle. It writes through the existing `ingest_source` contract,
records issuance time and kickoff/game identity, and uses no paid odds call. Only
previously verified outdoor venue grids are enabled; unlisted, uncertain-roof and
failed or stale forecasts remain explicitly unavailable. Forecasts are not field
observations or quantitative performance adjustments. The six-hour expiry uses the
earlier of now/kickoff for historical display. The NFL member desk exposes the source,
issuance time, wind, temperature, precipitation (if supplied), and freshness.
Dry-run does not persist forecasts or publish candidates.

For new automated research candidates, prior-week nflverse position-group allowance
ranks (minimum 24 defenses, each with 3 sampled weeks), last five appearances'
opportunities (targets, carries, attempts), and comparable-defense results over up to
ten appearances are available where backed. Historical quartiles are recomputed
before each historical game, not using future results. An identifiable adverse injury
report holds a candidate; absence of a report is never proof of healthy/active status.
Coverage, forecast exposure and matchup context inform ordering, with the existing
price/form rules still required. Thin samples are labeled, never converted into model
probabilities. Player team comes from the most recent historical row, not a confirmed
current roster. This is position-group context, not individual coverage assignments.
No migration, model/official pick gate, or published identity is changed.

Weather is published as sourced desk observations and context on new research legs,
not as standalone Dealer Zone posts. Existing published legs remain immutable.

### Phase 2: weather briefing and Zone operator preview
The NFL desk adds a collapsible 36-hour coverage rollup (current forecast,
listed indoor, and not verified), selecting the exact game from each row.
The selected game shows the kickoff through four-hour forecast when available,
with partial coverage called out. Wind >=20 mph or source precipitation/storm
language is a descriptive exposure flag only; it is not an EV signal, projection
or guarantee. Missing roof, mismatched venue/issuance, stale data and observations
outside the kickoff window cannot produce a current signal.

`scripts/operations/nfl-weather-zone.sql` is a **preview-first** server-origin
operator block, not an installed publisher, new cron, or API. It selects one
upcoming outdoor NFL game on the current Eastern day in the 20–120 minute
window, verifies the exact stored collector source, game, venue, kickoff,
issuance and hourly forecast, and prepares a native research-only card.
It refuses an unverified Dealer or missing source. It uses the existing
verified Dealer binding and profile/age checks, normal 35-second throttle,
transaction-local claims, advisory locks, deterministic per-day/game post ID,
empty legs and no stake. It verifies the resulting native marker, body and
attribution before the transaction can commit. Existing posts are not modified.
The source and canonical Game Room URLs appear in the body.

Default execution only previews a single eligible report. Actual publication
requires explicit owner-approved server execution in a transaction with
`SET LOCAL vq.nfl_weather_publish = 'on'`; normal Zone triggers remain in force.
No production SQL writes, migrations, schedules or notifications are part of this
draft. Re-read the live guard definitions and independently verify the post after
commit. To disable, simply stop invoking the operator block; no schema changes
to roll back. The automatic schedule is a separate release decision. A no-ready
result is not a successful publication, and unmapped or stale games are not
silently fabricated.

### Phase 3: exact-line market watch and opportunity trend

New research legs can describe the immediately preceding FanDuel observation for
the same game, player, market key, side and exact line, within the existing
seven-hour quote retrieval window. The market watch shows both observed prices
and timestamps plus the change in price break-even, not an inferred probability,
EV, steam signal or causal attribution. It does not alter candidate selection.
A withdrawn line, ambiguous duplicate, missing prior snapshot or switch between
standard and alternate markets cannot be represented as a continuous quote.
No additional odds requests or historical backfill.

Player opportunity now compares the five most recent appearances against the
preceding five only when both have unique, valid volume rows on the same team in
the current season. Missing values, trades, duplicate rows and cross-season
samples remain unavailable, not zero; sample coverage is explicit. This
describes observed role, never a projected workload. Existing price/form,
injury hold, weather and official/model gates are unchanged. The existing
candidate case and structured evidence carry these fields; old posts are not
rewritten.

# NHL shots on goal: Build a Lay (port of #357)

Elo's #357, rebuilt on today's writers. Draft and test only: no provider call, no production
migration, no merge, no deploy.

## What members get
- Label: Shots on goal (SOG). This is FanDuel's standard pregame full-game over/under on official shots on goal. It is not shot attempts, alternate milestones, a VQ projection or a live price. Overtime counts; shootout attempts do not.
- Lines appear only inside the last two hours before puck drop. A quote lapses 30 minutes after FanDuel stamps it, so an earlier pull would buy lines nobody could save.
- Builder and Save need the same game, player and line, with a current FanDuel Over and Under (exactly one of each) in the newest snapshot. Save also keeps the existing membership, age, session and pre-puck-drop rules. A moved line, a one-sided or duplicated quote, or a lapsed quote is refused. Nothing is filled in from older data.
- Shots count only from the game's latest prop pull, which is the #386 receipt in `nhl_scorer_snapshots`. Suppose a later successful FanDuel response withdraws the whole shots market, or returns nothing at all. Then `sports_home` hides the earlier pair and Save refuses it, even though it hasn't expired yet. Shots come back with the next pull that prices them.
- No grading. The grader returns PENDING for SOG instead of reading goals. Game Hub, Slots and publishing scope are unchanged.

## Credits (300 NHL day: 60 lines / 240 props, unchanged)
**Two separate changes.** (1) The shots request itself is gated by `NHL_SOG_ENABLED`. (2) The closing-pull scheduling below is **not** flag-gated: it changes NHL prop pacing as soon as the collector deploys, even with shots off. With shots off, it adds a reserved closing pull per game, a spare retry slot and closing-first ordering. On a 13-game night, most games get 4 final-window pulls and three get 3, where every game got 4 before. In exchange, every game gets one pull in its last 30 minutes, and the newest price at puck drop is at most 22 minutes old (replays below).

- With `NHL_SOG_ENABLED=true` (server-only, off by default), a final-window pull asks for four markets and costs 4 credits. Morning, midday and 2-hourly pulls stay at 3 and never include shots.
- Every game today holds back one pull in its last 30 minutes (the closing pull). That pull is due as soon as the game has none yet. Every other pull also leaves one spare credit slot in hand, so a failed closing request can be retried.
- A closing attempt is recorded before the paid call. A failed attempt has spent its slot, so its retry draws only on the spare. Each run serves games owed a first closing attempt before retries and before anything else.
- The morning and midday pulls hold back the same 12 credits per game as before. The 2-hourly pulls give way to every final window at full price. An extra final-window refresh leaves each later game as many final pulls as the current game has had.
- Replays on a 15-minute cron with 8 events per run, from `tests/sports-cadence.test.ts`:

| Slate | Shots | Spent | Final-window pulls per game | Shots from | Oldest price at puck drop |
|---|---|---|---|---|---|
| 13 games (3/7/10 pm) | off | 237 | 3-4 | — | 22 min |
| 13 games (3/7/10 pm) | on | 234 | 3 | 112 min | 22 min |
| 16 games at 7 pm | off | 237 | 3-4 | — | 22 min |
| 16 games at 7 pm | on | 236 | 2-3 | 97-112 min | 22 min |

  Every game keeps its morning pull and exactly one closing pull. With one failed closing request on the 13-game night, the retry lands 15 minutes later. With 16 games at one puck drop, the two closing runs of 8 have no slot left for a retry. A failed game then shows no shots line at puck drop rather than a stale one, and no other game loses its closing pull.
- `sports_reserve_credits` lets an NHL call cost up to 4. The 300 cap, college 50, soccer 40 and the >1000 account reserve are unchanged.

## SQL
`20261211220000_nhl_shots_on_goal.sql` patches five functions in place. Each must match today's production body hash, and each fragment must appear exactly once. Anything else stops the migration:
`ingest_sports`, `sports_reserve_credits`, `create_member_prop_lay`, `sports_home` and `sports_grade_market`. The #386 scorer snapshot writer is not touched and keeps its atomic membership with SOG rows in the same pull (tested). The rollback guards the post-migration hashes, restores the four writers byte for byte, keeps stored quotes and saved lays, and leaves the grader returning PENDING for SOG.

## Before anyone claims SOG lines are live
1. Mike approves the migration and the collector deploy (flag still off).
2. Authorize one staging FanDuel SOG event request (one market, one book, about one credit). Verify that the future-game mapping and the paired coverage are exact.
3. Signed in on staging: show SOG on the board, Save it, reopen it from My lays, and watch it expire at the 30-minute mark. The hosted `NHL shots on goal` check proves the same flow on synthetic data with the real writers, at 390px and 1440px, including a whole-market withdrawal.
4. Enable the flag. Then watch the cap, the latest coverage and Save on one evening slate.

Rollback: set the flag off first, and confirm the collector is back to three-market pulls. Then apply the reviewed SQL rollback.

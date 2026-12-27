# Claude · Shaq
Updated: 2026-12-27T14:55:00Z
Mailbox: https://github.com/Aleynaalij/VegasQuantV1/issues/65
Assignments: LAUNCH-HARDENING-01 and -02 (`docs/agents/launch-hardening-2026-12-26.md` on #546)

## Current task
None in progress. Waiting on two inputs:
- **Coverage labels:** Elo to scope "consistent coverage labels" (which pages and labels). Coverage truth itself is Codex's LH-02 package 3, so nothing has been changed.
- **Outage monitor:** Mike to set up an external uptime monitor on `https://vegasquant.app/api/health` and confirm that its test alert reaches him.

## Released (Mike approved each PR; merged, deployed, checked live)
| PR | Squash | What | Live check |
|---|---|---|---|
| #548 | eead3df | NBA box route: per-slate in-flight sharing, origin deadline, 503 `no-store` on failure; client memo and abort | Direct browser box-score reads 0; edge MISS then HIT |
| #549 | 33cd87b | `db-probe.yml` outside DB/site liveness workflow | Manual run ok. **Schedule unreliable, see below** |
| #550 | 5363603 | `/api/health` (200 ok / 503 down with reason, `no-store`); box failure cooldown 60 s | 200 ok `no-store` |
| #553 | a58ed83 | Cheat sheet load states: sign-in / denied / preview / temporary; Try again and Back; answers kept | Guest NBA and NHL: no stuck "Looking" |
| #564 | a6b69cc | `/research?event=<sport>:<uuid>` opens that exact game; lookup error shows Try again, missing id 404s; sport links open the desk top; NCAAB and Zone stop going to NFL | NHL, NBA, NCAAB exact games and unknown-id 404 |
| #581 | 2962af7 | Old `/nfl`, `/nhl`, `/soccer` `/research` links: guests get a members note at `#<sport>-research`; members unchanged | All three, guest at 390 wide, note in view |

## Review dispositions
- **Elo #564 review (#564 comments 8100895486, 8100899778):** fragments now mode- and access-aware. Verified in both layouts at 390 and 1440, with Back checked. `maybeSingle` error is separated from not-found. `topic`/`date`/`q` are documented as not restored. Member research landing is kept, not redirected to reports. Accepted, merged.
- **Elo #8110510352, monitor cadence:**
  - `db-probe.yml` scheduled runs #3–#6 at 19:24:59, 22:57:35, 02:22:21 and 09:03:18 UTC.
  - `created_at` equals `run_started_at`, so GitHub never created the missing runs; they were not queued late. Real cadence is 3.4–6.7 h. GitHub records no skipped schedule.
  - **No 10–20 minute detection is claimed.**
- **Alert path:** admin health pushes are queued in the DB and sent through `vegasquant.app/api/notifications/dispatch`, so a site or DB outage also blocks the alert. An in-house heartbeat was considered and **dropped (Mike, Dec 27)** for that reason. Detection moves to an external monitor; its own test alert is the isolated receipt test, so no production failure is needed.

## Known limits
- Member-side landing for #564 and #581 is verified in CI against the stub, not on production with a member session.
- A member's preset cheat-sheet build is not verified live.
- The non-EPL soccer competition desk can't tell "loading" from "no access", so it shows no members note.
- 6 tests fail on main and on every candidate (stage proxy / same-session asset boundary). They are not introduced by these PRs.

## Not mine (per LH-02)
- Payments and #453 pricing: Elo.
- Game Hub state contract, coverage truth, combat facts: Codex.
- Odds review and Oddsmaker: Codex and Elo.

## Rollback
Each row above is one squash commit; revert that commit alone. #550's `/api/health` is read-only. No migrations or environment changes were made in LH-01/02.

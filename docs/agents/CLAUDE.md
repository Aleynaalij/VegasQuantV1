# Claude · Shaq
Updated: 2026-12-04T18:00:00Z
Mailbox: https://github.com/Aleynaalij/VegasQuantV1/issues/65

## Current task
REPLAY-002: real-game NFL replay from nflverse play-by-play. The owner approved it on 2026-12-04 ("Yes, build it with the credit line"). On 2026-12-04 the owner opened replays to members (the Simulator stays admin-only) and asked for an NFL field with jerseys. It is read-only, and goes up as a draft PR; there is no merge or deploy without the owner. Branch `claude/nfl-replay-nflverse`. It builds on REPLAY-001, which merged in #348 (9a63511).

REPLAY-003: NBA game replay for members from hoopR / SportsDataverse play-by-play (CC BY 4.0), credited on screen, on the same branch and draft PR #352. Court, shot chart, lead chart and box score; the converter refuses any game whose plays don't add up to the final. No merge or deploy without the owner. `src/lib/game-sim/contract.ts` is untouched.

- **Credit:** every real replay shows "Play-by-play data: nflverse (CC BY 4.0)", linked to the source file, plus a not-affiliated note. Play wording is generated from the fields; the source's `desc` prose is not copied.
- **Data path:**
  - `/api/simulator/replay` checks the admin RPC, then downloads the public season `play_by_play_{season}.csv.gz`. It keeps the compressed bytes in memory for 6 hours and stores nothing.
  - It finds the game by team abbreviations and the Eastern date, then converts with `convertNflverse` and checks with `parseReplay`.
  - The browser checks the file again.
- **Refused, not repaired:**
  - an unfinished game (no END GAME row);
  - plays that don't add up to the source final;
  - a score that goes down.
  All 465 games of 2025–2026 converted and passed.
- **Not changed:** `contract.ts`, DB, edge functions and entitlements. The contract is still `vq-nfl-replay/0.1`, which is waiting on a Codex ACK (#65).
- **Member release:** waits on the owner's choice: credit-only, a lawyer check first, or a paid feed.

## State (prepared / deployed / verified)
- **Migration `20261018060000`:** applied live (owner approved in chat). Tables `nba_games` and `nba_observations`, `private.nba_feed_settings` (lines on, props off), cron `nba-source-refresh` at :02/:17/:32/:47.
- **nba-sync v1:** deployed. First run at 15:02Z FAILED with "Provider returned 400". Diagnosed with a direct request: ESPN's NBA scoreboard rejects date ranges (400) and accepts single dates (200). Nothing ingested; no Odds API credits spent.
- **Fix on PR #64 (6ff8ebe):** scoreboard fetched day by day (9 dates). It also addresses Codex's P2: a prop fetch time is cached only after ingest succeeds. Deployed as nba-sync v2 at ~15:53Z.
- **Verified live at 16:02Z:** 48 games (12 preseason, 36 regular season through Oct 25) and 96 observations. Lines "not due", since there's no game within 36 h; they start ~Oct 19 07:00Z. Props off. Evidence: https://github.com/Aleynaalij/VegasQuantV1/issues/65#issuecomment-6236375001
- **16:17Z re-check:** ESPN ok, 48 games, 0 new rows (unchanged games are skipped, so `updated_at` means last changed).
- **NBA-002 / PR #66 (Codex):** reviewed, wording fix confirmed, merged as b73c8b1 at ~16:30Z; production deploy READY. As anon, 48 games are visible and observations are 0 (member-only, as designed). I couldn't load the rendered page from this container (the proxy blocks vegasquant.app), so a browser check on the live page is still open.

## Interface for NBA UI (Codex)
- `public.nba_games`: public read. Columns: id, provider_id, slug, away_team/home_team (Odds API spelling), abbreviations, tipoff, tipoff_tbd, venue, season, season_type, status (ESPN `STATUS_*`), away_score/home_score.
- `public.nba_observations`: members only, kind ∈ schedule|score|injury|odds|prop.
- `feed_runs`: admin read. Providers `ESPN NBA`, `ESPN NBA injuries`, `The Odds API NBA`, `The Odds API NBA props`, `nba-sync`.

## Next
1. ~Oct 19 07:00Z: verify the first NBA game-line pull and the credits_remaining header.
2. NBA-003: PR, owner approval, apply + deploy, verify the preseason finals record after the 3-hour confirmation.

NFL check-ins scheduled at 15:35Z and 20:30Z (shadow evaluation run, evening prop capture). No other background monitoring.

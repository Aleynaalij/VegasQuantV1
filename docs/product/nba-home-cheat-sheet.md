# Home → Build My Cheat Sheet (NBA)

Separate consumer entry, not the Dealer publication or Blackbox. NBA Home CTA keeps the major-news banner and Headliner unchanged. The page opens on full-game recent form; period is visible without opening Customize. Filters cover games, sportsbooks, markets and side where the returned slate supports them. Use only the stored slate and exact quote observations. Full game supports points, rebounds, assists and made threes. First-quarter points/rebounds/assists use stored first-quarter appearances and a descriptive reference threshold. No 1Q sportsbook quote or 1Q made-three coverage is assumed.

Member and age verification run before reading or returning research, including PNG requests. No account, publishing, billing or provider writes. The page labels the 24-player research cap and offers 18 rows per page. Missing or conflicting stats are not zeros; pushes are separate from losses. The existing quote freshness rule withholds stale prices in the app and PNG. If the displayed rows changed before export, reject the export instead of substituting different odds. PNG is a manual download with the VQ name, slate, filters, market, side, timestamp, hit denominators and no personal data.

## Review gates

- Run focused scoring/PNG tests and TypeScript against the exact branch.
- In an isolated app test: Home CTA → member builder → change period/filter/page → matching PNG; check narrow phone and desktop.
- Check signed-out/expired and non-entitled access for both formats. Do not run member tests on production without separate agreement.
- Verify observed coverage by sport, period and book before expanding.
- No merge or deployment until reviewed and authorized.

## Signed-in preview acceptance

Use a separately protected, synthetic-only preview that serves this route; the combined-stage build intentionally disables it. Do not attach production credentials or trigger provider jobs.

1. On iPhone, sign in as an ordinary eligible test member and open the sheet from Home. Apply period, market, match and book filters; download and open the PNG. Compare the exact visible rows and their capture times, including a push and a research-only 1Q row. Check cold time to usable rows and time from Download to opening the file on a near-cap fixture.
2. Change a displayed quote between render and Download. The original download must not produce a file. Refresh in place, keep valid selections, review the changed rows, then tap Download again. Change the slate at the next-day boundary and check that an outgoing game filter clears.
3. Include a player with verified current team and historical appearances on a former team. A uniquely verified new-team quote must not lose that player's history, and a departed player must not appear in the former team's 1Q matchup. Covered by unit tests (`verifiedGamePlayers`); still to be seen on a signed-in preview.
4. Keep external sharing pending a review of the actual PNG fields, including thresholds on stale sportsbook rows as well as book, price and observation time on current rows. A synthetic preview export does not establish rights for forwarding real quotes.

## Current team (trades)

A player's latest box-score team is not treated as his current team. A player appears for tonight's game only when a stored sportsbook prop for that game names him, his normalized name maps to exactly one athlete, and no other game on the slate lists him. This applies to quoted full-game rows and to the 1Q research references. Recent form is joined by stable athlete ID, so a traded player keeps the games he played for his former team.

Players on tonight's teams who can't be verified this way are left out, and the page shows how many. This covers players without a listing, players listed in two games, and players whose names are ambiguous. Known gap: a player traded in from a team not on tonight's slate who hasn't yet played for tonight's team isn't loaded at all. Covering that needs a roster source we don't have today, and no new provider is in scope.

## Field provenance (app and PNG)

| Field | Source |
| --- | --- |
| Sportsbook name, price, line (point), capture time | Odds provider snapshot stored in `nba_observations` (kind `prop`) by `nba-sync`; price is shown only while the quote passes the existing freshness rule |
| Player name, matchup, team abbreviations | ESPN schedule and box scores already stored in `nba_games` / `nba_player_results` |
| Hits, misses, pushes, sample, 1Q values | Computed by Vegas Quant from stored box scores (`nba_player_results`, `nba_player_periods`) |
| 1Q reference threshold | Computed by Vegas Quant (median of recorded 1Q appearances + 0.5); not a sportsbook line |
| Slate date, filters, branding, disclaimer | Vegas Quant |

Removing prices does not by itself make forwarding real quotes permissible. Lines, books and capture times are still provider data. External sharing stays pending a terms review. There has been no vendor outreach.

## NHL (`/nhl/cheat-sheet`)

Same page, gates, filters, refresh-before-download rule and PNG. The only sportsbook source is the FanDuel shots-on-goal and goals lines the scheduled pull already stores. A line appears only while it is current, and only when both sides are priced (the same reader as Build a Lay). Points aren't offered: stored NHL box scores have no assists, so they couldn't be settled. There is no period filter.

Identity and team follow the NBA rule. FanDuel names the player only, so the name must match exactly one skater who has played for either team this season, and no other game tonight may list him. Recent form is joined by athlete ID across every team he has played for, using recorded finals only (`nhl_skater_games` plus `sports_result_progress` FINAL). The slate is the Eastern date of the next game that hasn't started.

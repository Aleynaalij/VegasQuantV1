# Player prop page

Route: `/nba/props/player?game=<nba_games id>&athlete=<ESPN athlete id>&stat=pts`. Members only,
gated by `membership_status` exactly like the Prop Finder (admins too); everyone else sees a
membership prompt and loads no slate. Each Prop Finder sheet links to it. Without a player in the link, the page lists tonight's players with a line.

What it shows, from data we already store (no new sources, no provider calls):

- Stat tabs: points, rebounds, assists, threes, PRA, P+R, P+A, R+A.
- Every recorded game against the line as bars, with Season / L5 / L10 / L20 / vs-opponent hit
  rates (always with the games behind them).
- The line: FanDuel's for points and rebounds; for stats we don't collect lines on, a reference
  line (the half point at or below his average), labelled, with no price. The reader can move it.
- Market fair: no-vig over chance averaged across books at that exact line, next to his season hit
  rate, with the gap and a small-sample flag. Labelled as a comparison, not an edge: our season
  backtest found the no-vig price predicted better than hit rates.
- Our existing projection (minutes, matchup) when the line is FanDuel's; held on late scratches.
- Recent trend: last 5 against everything before (only with 5+ earlier games).
- Books at the line, each with its no-vig over.
- Teammates out tonight: his numbers with and without them, for any stat.
- "When his line hits": teammates with a line tonight, their record in his hit games against all
  shared games.

Not in Phase 1: first-quarter props (needs play-by-play), shot charts (no shot-location source),
written matchup grades.

Screenshots use synthetic players from `/design-preview/player-prop` (only with
`VQ_DESIGN_FIXTURES=1`).

## 1st quarter tab

A **Full game / 1st quarter** toggle sits above the stat chips. On the 1Q tab every number (chart,
windows, average, hit rates, trend, teammate-out splits) reads his first quarters from
`nba_player_periods`, which the nightly results job derives from ESPN play-by-play and records only
when each player's quarters add up to his box score. Games without a recorded first quarter are left
out, not counted as zero. No first-quarter book lines are collected, so the 1Q tab uses a movable
reference line with no price, edge or projection; 3s and teammate correlations stay full game only.
Open it with `&scope=q1`.

![1st quarter, phone](1q-390.png)

## Shot chart, on/off, pace and line history

Members see four more sections on the full-game tab:

- **Line history**: every stored quote change for tonight's book line (FanDuel for points and rebounds, otherwise the main book). There's no archive of earlier seasons' closing lines.
- **Shot chart**: every field goal attempt from ESPN play-by-play, with zone splits.
  - A game is recorded only when each player's makes, attempts, threes made and three attempts equal the box score.
  - Missed end-of-period heaves are left out, as the box score does.
- **On and off the floor**: the team's margin per 48 minutes with him on and off, rebuilt from starters and substitutions.
  - Recorded only when every player's seconds are within a minute of his box-score minutes, and each side adds up to five players × the game's length and score.
- **Pace**: possessions per 48 minutes (FGA + 0.44 × FTA − OREB + TOV, both teams averaged) for both teams, with league rank.

Tables: `nba_shots`, `nba_player_onoff`, `nba_team_box`. They're written only by `record_nba_game_detail` from the `nba-results` job, which backfills older games 24 per run.

![Sections at 390px](court-390.png)
![Sections at 1280px](court-1280.png)

## Saved players and alerts

Members save a player from his page; the player picker lists saved players with tonight's game.
Every 15 minutes (`nba-player-alerts`, pg_cron) the database sends a `player` notification, through
the existing emitter (in-app, push, preferences, quiet hours, one per event), when a saved player:

- is listed **Out** on the latest injury report for a game in the next 36 hours, or
- has his FanDuel points or rebounds line move a point or more from the first line stored for that game.

Only current members and admins are alerted; 50 saved players at most. Table: `nba_followed_players`
(own rows only).

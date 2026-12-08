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

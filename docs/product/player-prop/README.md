# Player prop page (Phase 1, admin preview)

Route: `/nba/props/player?game=<nba_games id>&athlete=<ESPN athlete id>&stat=pts`. Admin-only
(`is_admin`, MFA session), like the Simulator. Admins also get a "Player page" link in each
Prop Finder sheet. Without a player in the link, the page lists tonight's players with a line.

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

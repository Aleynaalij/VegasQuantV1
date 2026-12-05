# Soccer coverage for Projection vs. the Line and Build a Lay

The launch scope is 15 competitions. Premiership means Scotland and 1.5/2.5
means full-match goals, measured as over/under rates across completed matches.

| Competition | The Odds API key |
| --- | --- |
| English Premier League | soccer_epl |
| FA Cup | soccer_fa_cup |
| La Liga | soccer_spain_la_liga |
| Ligue 1 | soccer_france_ligue_one |
| Serie A | soccer_italy_serie_a |
| Coppa Italia | soccer_italy_coppa_italia |
| Bundesliga | soccer_germany_bundesliga |
| UEFA Champions League | soccer_uefa_champs_league |
| UEFA Europa League | soccer_uefa_europa_league |
| Liga Portugal | soccer_portugal_primeira_liga |
| Süper Lig | soccer_turkey_super_league |
| Eredivisie | soccer_netherlands_eredivisie |
| Saudi Pro League | soccer_saudi_arabia_pro_league |
| Scottish Premiership | soccer_spl |
| Brasileirão Série A | soccer_brazil_campeonato |

Source: https://the-odds-api.com/sports-odds-data/sports-apis.html .
A competition key confirms catalog coverage. Verify book, market, refresh budget,
historical statistics and image display rights separately.

- Research cards: show match goals per game, goals conceded per team per game,
  competition top scorers, team form over the last five completed matches, and
  over/under 1.5 and 2.5 rates with a sample count. Player cards show last-five
  appearances and shots on target where supported. Distinguish zero from missing.
- Build a Lay: offer verified sportsbook quotes for player shots on target,
  anytime goalscorer, and team/match corners, match goals and total cards where
  available. Retain book, timestamp, side, period, line and settlement rules.
  Top-scorer rankings and averages are research context.
- Projection vs. the Line: show a model projection only where a validated
  projection exists for that exact market. Historical form can appear as research.
- Join player headshots by verified player ID. Use rights-cleared images and
  a neutral icon when unavailable. Use club marks for team-level cards.
- Start with one EPL match as an integration test. Verify fixture IDs, source
  attribution, 90-minute versus extra-time settlement for cup matches, and
  card-count versus booking-points markets before expanding by competition.

## Candidate integration

On an isolated local or preview target, set server-only SOCCER_REVIEW=1 and
supply a reviewed SOCCER_REVIEW_SNAPSHOT matching src/lib/soccer-snapshot.ts.
The research panel on Build a Lay hides itself for absent or malformed input.
It renders form, scoring leaders, photo attribution and exact paired lines.

Member submission is pending an approved soccer source and server-side quote
revalidation. The current saved-lay RPC is NBA-specific. Do not attach soccer
quotes to the existing save/export flow until the server validates competition,
period, settlement, exact line, quote freshness and member access. Home
Projection vs. the Line still needs a validated projection source and integration.

## Storage migration

`20261204170000_soccer_source_tables.sql` seeds 15 competitions and adds
provider-scoped teams, players and matches, regulation match and player results,
and append-only paired bookmaker quotes. Results can drive form and top-scorer
calculations. A photo requires an HTTPS rights reference and attribution. The
reader must still verify the source grants display rights. Soccer reads require
membership and the age gate; ingest uses the existing service role. This
migration creates storage only. It does not fetch data or enable soccer lay saves.

## Live quote pilot and saved-lay validation

The opt-in `soccer-sync` worker uses the existing feed authorization and Odds
API key. It makes one request per invocation for one explicitly configured
`SOCCER_ODDS_PILOT_MATCH_ID` when `SOCCER_ODDS_ENABLED=true`. Leave disabled until
a reviewer verifies the match mapping, FanDuel regulation settlement and budget.
No schedule is included. Pilot markets are match goals and corners, read from
FanDuel by default or DraftKings when the worker is called with
`{"book":"draftkings"}`. Each quote is stored and shown under its own book, and a
saved leg's identity includes its book, so the same selection saved from two books
is two lays. On Dec 5 FanDuel's alternate corners carried two unlabelled Overs and
Unders per line (exact pairing refuses them). Cards are not collected, shown or
saveable: no source states whether a line settles on a card count or booking
points, and a line's size cannot establish it. Lifting that needs provider or
sportsbook evidence of card-count settlement, as do player shots and the
results/headshot feed. A market absent from a response is stored as an empty batch
that withdraws its old lines, dated by the book snapshot or, when the vendor dates
nothing, by the time taken just before the request.

The service-only ingest RPC records the latest market batch atomically. A newer
empty batch withdraws old lines, and retries cannot overwrite a newer batch.
The soccer-only saved-lay RPC accepts quote IDs and sides. It rebuilds stored
legs from current FanDuel prices, requires membership and age eligibility, and
rejects withdrawn lines or started fixtures. The existing NBA RPC is unchanged.
The isolated soccer lay board reads current quotes and calls this RPC. Saved lays display soccer labels alongside the existing NBA labels.

Run the in-memory PostgreSQL integration test with
`node supabase/tests/soccer-ingest-and-lays.mjs`.

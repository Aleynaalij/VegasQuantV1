# Soccer Desk coverage · issue 468

## Observed on December 13, 2026

Production schedule samples use /api/soccer/fixtures?league=ID&week=0 (Dec 13–19 ET) and week=-1 (Dec 6–12 ET). All 28 boards returned zero missing days. The EPL sample is a separate read of the next ten days of sports_games. Match links are live and can change. A dash means the sampled page did not show that field. It does not imply zero. EPL and Coppa Italia samples were pregame.

The last two columns use an offline replay of these two weeks through the new calculation. They show one 2026 fixture per available competition, its ESPN home/away IDs and the counts of verified earlier regulation games for each side. Counts above zero also populated season W/D/L, goals scored and allowed, both scored and over 1.5/2.5. This short replay had no same-competition repeat meetings and never met the forecast threshold. The H2H column independently checks ESPN's cross-competition meetings on the **existing match page**.

| Competition / provider | Current / prior fixtures | Match evidence | H2H | On target / corners / cards | Goal / assist | Replay event (home/away) | Form samples |
|---|---:|---|---|---|---|---|---|
| Premier League · eng.1 | 12 next 10 days | [401879207](https://vegasquant.app/soccer/matches/eng.1/401879207) | Yes | — / — / — | — / — | EPL reader | Not replayed |
| LaLiga · esp.1 | 9 / 11 | [401882776](https://vegasquant.app/soccer/matches/esp.1/401882776) | Yes | Yes / Yes / Yes | Yes / Yes | 401882758 (243/87) | 2 / 1 |
| Ligue 1 · fra.1 | 3 / 9 | [401876372](https://vegasquant.app/soccer/matches/fra.1/401876372) | Yes | Yes / Yes / Yes | Yes / Yes | 401876368 (167/176) | 1 / 1 |
| Serie A · ita.1 | 11 / 10 | [401875007](https://vegasquant.app/soccer/matches/ita.1/401875007) | Yes | Yes / Yes / Yes | Yes / Yes | 401874973 (3997/115) | 2 / 1 |
| Bundesliga · ger.1 | 9 / 8 | [401884706](https://vegasquant.app/soccer/matches/ger.1/401884706) | Yes | Yes / Yes / Yes | Yes / Yes | 401884699 (11420/124) | 1 / 2 |
| UEFA Champions League · uefa.champions | 0 / 18 | [401915290](https://vegasquant.app/soccer/matches/uefa.champions/401915290) | — | Yes / Yes / Yes | Yes / Yes | 401915367 (359/86) | 0 / 0 |
| Liga Portugal · por.1 | 7 / 9 | [401885383](https://vegasquant.app/soccer/matches/por.1/401885383) | Yes | Yes / Yes / Yes | Yes / Yes | 401885366 (21613/3699) | 1 / 2 |
| Eredivisie · ned.1 | 9 / 7 | [401875514](https://vegasquant.app/soccer/matches/ned.1/401875514) | Yes | Yes / Yes / Yes | Yes / Yes | 401875510 (153/146) | 2 / 2 |
| FA Cup · eng.fa | 0 / 5 | [401933795](https://vegasquant.app/soccer/matches/eng.fa/401933795) | — | Yes / Yes / Yes | Yes / Yes | 401933801 (2588/340) | 0 / 0 |
| Coppa Italia · ita.coppa_italia | 2 / 0 | [401912258](https://vegasquant.app/soccer/matches/ita.coppa_italia/401912258) | Yes | — / — / — | — / — | 401912251 (114/109) | 0 / 0 |
| UEFA Europa League · uefa.europa | 0 / 18 | [401915511](https://vegasquant.app/soccer/matches/uefa.europa/401915511) | Yes | Yes / Yes / Yes | Yes / Yes | 401915493 (103/366) | 0 / 0 |
| Süper Lig · tur.1 | 10 / 9 | [401888222](https://vegasquant.app/soccer/matches/tur.1/401888222) | Yes | Yes / Yes / Yes | Yes / — | 401888216 (432/9078) | 1 / 1 |
| Saudi Pro League · ksa.1 | 9 / 10 | [401900898](https://vegasquant.app/soccer/matches/ksa.1/401900898) | — | Yes / Yes / Yes | Yes / — | 401900850 (929/21833) | 1 / 2 |
| Scottish Premiership · sco.1 | 5 / 4 | [401878311](https://vegasquant.app/soccer/matches/sco.1/401878311) | Yes | Yes / Yes / Yes | Yes / — | 401878307 (264/260) | 1 / 1 |
| Brasileiro Série A · bra.1 | 0 / 0 | No fixture | — | — | — | — | — |

## What drives each field

- EPL uses sports_home, epl_results_v1 and sports_book_quotes. The other boards use ESPN competition slugs and league:event identities. Keep those separate from database UUIDs. The registry has 15 entries. A league switch unmounts the old board. The report verifies the league, event, ET date, kickoff and both team IDs before joining a summary. No match by display name.
- Member access uses the existing authenticated sports_home access decision. Responses are private and uncached. Only normalized public ESPN inputs are shared. The fixture cache includes league and date. Historical caches include league and both interval boundaries. The summary URL includes league and event. Errors produce explicit unavailable or partial states.
- Opening a report requests up to nine four-month scoreboard windows on a cold cache. Only confirmed regulation finals before the earlier of today and the fixture day in UTC enter the sample. Form uses up to five recent games per side. Season aggregates match ESPN season year, including calendar-year leagues. Extra time and shootouts are excluded. Match stats, cards, scorers and assists come directly from the summary when reported.
- Forecasts use the existing experimental fit with goals only, no shots proxy, XI or red-card adjustment. No training on EPL results for another league. Minimum 300 games in the model window and five per team in the prior year, both clubs represented this season, latest league result within 21 days and all history blocks available. Block cups, UEFA tournaments, neutral fixtures, TBD and started games. No non-EPL calibration or betting edge is claimed.
- Odds and builder coverage remain EPL only. The live ten-day soccer store contained 12 EPL games and no other competition. Fixture 401879207 maps to 482c069b-8683-43e8-adc9-8094a52b3174 and had h2h, totals, scorer, assists and shots-on-target records within 12 hours. Fixture 401879205 had result and total records only. A stored quote does not prove current slip eligibility. sports-sync/normalize.ts routes soccer to eng.1 and soccer_epl. PropLine also pins soccer_epl. No other competition has a verified game UUID, book ingestion or save mapping here. Paid-provider entitlements are unverified. No credit or provider settings changed.

## Release checks

Local Chromium rendered the panel at 390 and 1440 pixels using the replayed boards for 13 competitions, isolated session and network stubs, and no horizontal overflow. The synthetic model test separately checks a populated forecast. Neither test establishes hosted staging parity.

Before release, verify authenticated staging with full ESPN history, provider range completeness, forecast calibration, cross-league switches and revocation. Record populated samples, including Brazil when scheduled. Validate per-competition bookmaker entitlement, credit allocation, regulation settlement, game UUID binding, freshness and save rejection before enabling comparisons or slip actions. Do not load other leagues into the unpartitioned EPL history RPC. This change fills a read cache on demand only. No permanent production history import ran.

## Follow-up to #470 · Dec 13 ET

The earlier EPL-only pricing and range-read observations above describe the first release. ESPN rejected multi-date scoreboard queries with HTTP 400. The competition worker now imports individual dates into private.competition_days, newest first, at 30 dates/minute during backfill. Track completed dates, not cron success. Check failed dates after three attempts. Member reports use nine date windows with explicit completeness and exclude missing history from forecasts. Only completed regulation results count. The free provider calendar does not verify league-wide completeness independently.

All 14 non-EPL provider event lists were reachable. On the seven-day audit, 10 competitions matched at least one ESPN kickoff and team pair. UCL and Europa League had later events only. FA Cup and Brazil returned no listings. Unmatched names are skipped. Provider catalog listing does not guarantee any player market.

The existing soccer ledger is shared with EPL. Each rotation examines up to three leagues in round-robin order and prices at most one competition and one due player event. It may return no quotes. Price pulls use the existing sport lease, reserve floor, 20 line credits and 20 prop credits per ET day. Coverage is necessarily partial. Never increase caps automatically. See soccer-competition-jobs.sql for the two server schedules. Stop the rotation by unscheduling competition-price-rotation independently from competition-history-days.

On Dec 13, seven Serie A fixtures returned 129 match outcomes in total. Napoli v AC Milan, ESPN 401875028, returned 233 player outcomes across books. These are not unique selections. UUID, league, both sides, event and kickoff bind the current board. Member access, age, session and latest book checks remain in Save. Unavailable prices stay absent. No EPL history or combined goal-or-assist prices are substituted. No prices imply a modeled recommendation.

Isolated Chromium at 320/390/1440 used a replay of two books with a stub session to add a leg, open the slip and change markets. Production read-only replay of the soccer branch of Save returned FanDuel +190 for Rasmus Hojlund and no result for an unknown player. Full authenticated hosted Save and reload still require a member session.

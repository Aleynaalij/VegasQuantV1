# NFL L5 and TODAY: read-only data draft

Owner assignment: [Elo, #546](https://github.com/Aleynaalij/VegasQuantV1/pull/546#issuecomment-8125804854).
Base for latest integrated review: `92119d79a93e1179ca320b1a0f69bb09153dc8c4` (#589).
This draft is not a deployed feature, approved positive-assessment policy, Oddsmaker verdict, selection gate or action authorization.

## Mapping audit

| Existing source                                                | Meaning / join                                                                                                                    | Draft consumer                                                                                   |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `published_legs`                                               | Immutable `candidate:<release UUID>:<1-based leg_index>`, exact game, name, market, quote, price and provider quote timestamp     | `nflTodayIdentity` constructs expected identity from the displayed row, not the context response |
| `candidate_releases.candidates[leg_index - 1]`                 | Exact release ordinal, never a normalized player-name lookup                                                                      | Draft member projection checks candidate matches the published row                               |
| `private.nfl_selection_gate_decisions`                         | `entity=research_board`, accepted, exact immutable evidence equals candidates                                                     | Read context only for an accepted research release; acceptance is not current approval           |
| `research_evidence.scouting.matchup`                           | Position-group allowance per game, rank **1 = least allowed**, sample count; no named-CB assignment                               | Published historical opponent context, no forecast/probability                                   |
| `scouting.volume`                                              | Attempts/carries/targets over five recorded appearances                                                                           | Historical opportunity context, not confirmed current routes or snaps                            |
| `scouting.comparableSample`                                    | Count in a pregame defensive allowance quartile                                                                                   | Thin below three; even larger counts lack persisted game dates/receipts                          |
| `scouting.availability/hold/risky`                             | Producer summary, not an independently dated official receipt                                                                     | At most a published-context caution, explicitly verification incomplete                          |
| `source_observations`                                          | Exact game, book, provider market, Over, point = N - 0.5, price and observed timestamp; one matching observation/outcome required | Receipt ID/fingerprint, recorded-source marker and observed/recorded times; ambiguity fails closed                    |
| `source_observations.fingerprint`                              | Database observation fingerprint                                                                                                  | **Not** a raw source-file SHA256; no claim of source-byte authentication                         |
| Newer same-book/provider-market observation                    | Can remove/change the selection                                                                                                   | Invalidates old receipt currency even when old price remains in immutable publication            |
| `nfl_research_withdrawals`                                     | Exact leg key                                                                                                                     | Absent from active projection; no price/threshold/market siblings inherit withdrawal             |
| `leg_history`, `useLegForms`, `FormGauge`                      | Existing historical cleared/sample/median                                                                                         | Unchanged; never input to TODAY assessment                                                       |
| `researchQuoteHold`, `LegActions`, copy/Add/Gambly/tail guards | Existing action rules                                                                                                             | Unchanged; TODAY never grants action permission                                                  |

Read-only production inspection found the current producer stores descriptive summaries rather than a dated evidence inventory. A bounded query of releases created December 27 with future games returned three leaves, all with scouting but missing availability, dated comparables and subject ID. This is a sampled observation, not a claim that every historical release lacks evidence.

## Current safe behavior and remaining evidence gap

`assessNflToday` emits **UNVERIFIED** by default. Current producer fields cannot support FAVORABLE or NEUTRAL. Those vocabulary members are reserved; there is deliberately no positive-label code path. A complete legacy scouting object, high allowance rank, evidenceCount, availabilityFresh or a historical 5/5 cannot overcome missing subject/roster binding, dated comparable games and official availability receipts.

A current exact quote plus a published hold/risky/adverse-availability flag can emit **CAUTION**, meaning only “Published research contains an adverse-context warning; current verification is incomplete.” It does not claim a fresh medical determination. Missing/expired/ambiguous quote, revoked access or expired game is UNVERIFIED, even if an old warning exists. Existing holds remain authoritative.

Required before a positive assessment can be proposed: independently bound current player/team/opponent and exact subject, dated/source-bound comparable games with a sufficient non-cherry-picked sample, current role/opportunity evidence, timestamped primary availability, relevant rest/script/weather receipts, exact current quote and an independently reviewed deterministic rule version. This draft neither fabricates those fields nor changes the producer to collect them. NFL first; no NBA/Q1 mapping or claim.

The eight-hour quote bound reuses the research-board gate, not #584 fixture TTLs. It is an upper-bound rejection rule, **not** a claim that an eight-hour-old quote is executable. `quoteAsOf` refers only to the quote receipt. `publishedAt` is publication time; `assessedAt` is evaluation time. Non-quote context has null source observation time where it was not persisted. Never display publication time as “current evidence as of.”

## Read boundary proposal — NOT APPLIED

`scripts/proposals/nfl-today-context.sql` is deliberately outside `supabase/migrations`. No route, hook, client loader, migration activation, grant or production write is included.

The proposed `member_nfl_today_context_v1(p_keys text[])` accepts at most 32 canonical keys. The public invoker wrapper delegates to a narrow private definer with explicit `auth.uid()` and existing age-aware `private.has_membership()` checks. It bypasses source RLS only inside that explicitly guarded, whitelisted read boundary; it does not grant raw-table reads. Guest execute is revoked; missing user/membership/age authorization fails rather than returning a misleading empty successful response. No service credential reaches the browser.

Return: JSON array keyed by full identity, version, publication/expiry/kickoff, exact quote receipt count and optional receipt, and whitelisted scouting context. No raw candidate, prose blob, historical clear rate, edge, confidence, model field, comparable cleared count, original source URL or unrelated account data is returned.

Access is rechecked on every call. Before activation, review private schema/function privilege conventions, the actual member/age policy, RPC performance and real signed-out/member/revoked sessions. PGlite tests use explicit local auth/age stubs and are not certification of hosted RLS or real member/iPhone behavior.

## Claude integration contract

1. After separate read-contract approval, use the existing authenticated Supabase client and shared batching/invalidation pattern, not per-row polling or a service key. Until then, render UNVERIFIED without calling the nonexistent RPC.
2. The displayed published-row query needs `release_id,leg_index,odds` in addition to current `leg_key,name,market,game_id,quote,quote_observed_at`. No UI files are modified by this draft.
3. Construct each expected identity with `nflTodayIdentity(row)`. Invalid/unsupported identities stay unverified. Do not trust identity from the response as the expected value.
4. Pass a successful array to `nflTodaySnapshot(expected,response,now)`. For denied/error/missing/revoked responses pass null/empty and **replace** all old context. Duplicate response identities are ambiguous and unverified. Do not merge retained badges.
5. Render TODAY separately from L5 and Oddsmaker. Use assessment reason, evidence and gaps in compact expandable details. A quote-only as-of must be labeled quote time. Refresh must reevaluate with current time and clear context on auth changes.
6. Keep withdrawn rows off the active list and all existing action controls unchanged. Verify 390px/1440px signed-out/member fixtures and accessibility in Claude's separate draft.
7. Once exact evidence is available, propose and independently review positive-label rules in a separate revision; do not enable reserved labels from arbitrary booleans.

## Verification

Run `node --import tsx --test tests/nfl-today.test.ts` (includes disposable local SQL harness) and strict affected TypeScript. Tests cover each identity dimension, different market/threshold isolation, missing/duplicate refresh, unchanged 5/5, complete-but-unverified legacy fixture, thin samples, adverse context, unsupported periods, quote ambiguity/currency/removal, guest/nonmember/age denial, raw-table denial, exact immutable gate evidence, withdrawal and kickoff/TBD.

No full-app build, hosted member acceptance or UI acceptance is claimed by these local tests. No production writes, collector/provider spend, Home/POD changes, publication mutation or release is authorized by this draft.

## Elo revision — December 27

Read activation remains blocked. The earlier revision whitelisted scalar types and bounded string lengths, but its host allowlist could not prove that a URL path was public or free of credentials. The follow-up removes original source URLs entirely (see below).

The assessor now requires an explicit false withdrawal marker, observedAt <= recordedAt <= publication, and a matching exact current leg_book_prices row. Missing/different/stale current book price, same-time duplicate or contradictory market snapshots, and a later same-market snapshot invalidate quote currency. Publication receipts remain historical snapshots, never claimed executable book quotes.

Tests add nested scouting JSON and URL-secret omission, missing withdrawal state, pre-observation recording, same-time contradictory snapshots and changed current book price isolated by full leg key. These are proposed/local read-boundary tests, not hosted activation proof.

The product gap remains open: enabling a permanent all-Unverified UI does not complete the requested TODAY feature. A separate narrowly scoped evidence draft must preserve source-bound subject/roster identity, comparable game IDs/dates, timestamped primary availability and reviewed qualitative rules from existing datasets before positive labels or a live read can be released. Elo also supplied a Greg Dulcich played-zero/participation history regression for separate verification; it is not a confirmed live ingestion bug or authorization to rewrite results.


## Post-#589 review: private source links and evidence coverage (December 27)

In response to [Elo's review](https://github.com/Aleynaalij/VegasQuantV1/pull/546#issuecomment-8130463134), the member projection omits both quote and injury source URLs at the SQL boundary. Only a boolean `sourceRecorded` indicates a nonempty, syntactically bounded HTTPS locator exists in the internal quote receipt. It is **not** a public URL certification, source-byte authentication or a guarantee that the source is current. Exact quote identity, receipt ID/fingerprint, chronology, current price and ambiguity checks remain required. The TypeScript member assessment requires this marker, refuses unexpected legacy quote URLs, and always emits null for the UI's compatibility `sourceUrl` field. No raw injury source is read or rendered. Availability text is reduced to a finite set of known status tokens, not arbitrary stored prose; even explicit legacy Active/Available/Healthy is unverified. Existing hold/risky and known adverse status warnings remain caution-only. Tests inject private-looking paths on otherwise permitted hosts, path-embedded secret strings, userinfo, query strings, malformed nested status and missing source markers; no test fetches those URLs.

**Read-only production coverage check, December 27, 22:55 UTC:** the repeatable SELECT in `scripts/proposals/nfl-today-evidence-audit.sql` returned 16 upcoming NFL games and 12 active research legs. All 12 have historical `leg_history.player_id`; none has the candidate scouting subject or dated-comparable fields checked by this audit, and none has a legacy availability value. Across upcoming games, 410 injury observations with observed/recorded timestamps in the bounded 48-hour window cover all 16 games, but **zero** contain a recognized stable athlete-ID field or coverage marker. A row count, timestamp or complete team list alone is not proof of active status. The older Elo negative example (no recent exact-game injury receipt) is reproduced by the offline audit fixture; the audit's newer window does not contradict the older point-in-time observation.

The existing `leg_history.games` rows are a useful starting point: 60 historical entries, 54 unique canonical schedule candidates by season/week/opponent, six unmatched, zero explicit game-ID/source fields. The stored NFL Next Gen Stats snapshots have a snapshot ID, source SHA256, retrieval time, player GSIS ID, season/week, team, position and role metrics (targets/carries/attempts). The read-only audit matches 51/60 historical entries to exactly one NGS row by stable ID, family, season and week; **46/60** also have one canonical game with the exact NGS team and stored opponent codes. No fuzzy names, guessed aliases or arbitrary tie-breakers; absent or ambiguous joins stay missing. These are candidate historical joins, not verified complete participation, roster or comparable-defense evidence. The audit does not claim that NGS omits only non-participants; it does not use stat absence as zero and does not change L5.

| Remaining requirement | Minimal source-bound draft path | Fail-closed rule |
| --- | --- | --- |
| Current athlete/team and opponent | Bind published subject to current official roster/event ID and stable athlete crosswalk, then canonical game/team IDs. Historical GSIS ID is only the starting key. | Old team, names alone, conflicting crosswalk, incomplete roster, unknown activation = unknown. |
| Past comparable games/role | Use retained NGS snapshots with exact ID, metric family, season/week and canonical team/opponent game; retain snapshot ID/hash/retrieved time, game ID/date, metric/role, participation and completeness. Derive position-group allowance strictly from pre-evaluation games with coverage controls, not a later rank. | No missing-stat-to-zero coercion; no cherry-picking, duplicate/stale or unknown participation. Minimum comparable sample and rank coverage independently reviewed. |
| Primary availability | Existing injury observations have names/status/team/position, not a verified athlete/roster crosswalk or event-complete report. Preserve exact primary report event, athlete ID, official publication/observation/recording times, explicit status, and evidence for current roster/activation. | No injury entries, wrong game, missing athlete, stale/conflicting, incomplete report or IR/no activation cannot establish Active. |
| Exact quote and conditions | Existing read contract plus reviewed weather/rest/script evidence and source timestamps. | No quote, missing material context, contradictory receipt or outdated exact price => unknown. |

Next implementation needs reviewed evidence contracts for the current roster and official availability sources (no new paid API), and a source-bound historical inventory with participation and complete-stat controls. Only then review deterministic qualitative labels: same historical 5/5 can be favorable against a supported soft opponent and caution against a strong opponent; unknowns must not pass. No label is a probability, an EV claim, or Oddsmaker approval. No positive-label path, production RPC, migration, provider intake or publication mutation is enabled here.

The audit is intentionally a separate read-only aggregate query, not a member callback. It outputs counts rather than raw observation payloads, URLs, players or account data. The associated local PGlite fixture covers exact-game and time exclusions, no injury rows, wrong-athlete field presence, missing/ambiguous historical games, duplicate NGS player-week and same-time snapshot conflicts. A successful source join is a coverage diagnostic, not proof of current availability. The follow-up's tests also verify that legacy completeness flags and supposedly active statuses cannot promote TODAY.

## December 28: actual source-bound matchup batch (review only)

This revision supersedes the summary-only limitation above for historical matchup and
opportunity context. The feature remains disabled pending independent review and owner
approval. No source collection job, database migration, writer, grant, UI switch, new API,
publication, or production data write has been activated.

`scripts/proposals/nfl-today-evidence.py` is a repeatable local-only producer; it reads
four supplied snapshots and an optional official report, validates exact GSIS athlete
and current-week roster, canonical game/season/week/team/opponent, and computes position-group
market-specific allowance from **all 32 teams** and all matching scheduled prior-week games.
Explicit LA→LAR and WAS→WSH are the only aliases. A missing game/group/stat or duplicate
athlete makes the entire rank unavailable. Prior-week-only evaluation prevents leakage;
historical comparable tiers are computed *as of each historical week*, not using today's rank.
No L5 clear rate, inferred zero, or model score enters the calculation. Historical opportunity
counts require an explicitly positive recorded attempt/carry/target; games with zero
opportunity are not certified played-zero appearances. They are omitted, not converted to a
miss. This is opportunity-conditioned historical context, not a complete participation
inventory, future game script, or current confirmed depth-chart role.

**Real source snapshots** collected 11:24–11:28 UTC December 28, assembled 11:29 UTC:
- [nflverse weekly player stat source](https://github.com/nflverse/nflverse-data/releases/tag/stats_player), `stats_player_week_2026.csv`, SHA256 `f46ff482ec3e02e49e352c87062141c775fd8ca0de1a54cacd0d3a1085083aea`. 16,538 rows; 224 canonical prior-week games match before week 16 (the partial week 16 is excluded).
- [nflverse weekly rosters](https://nflreadr.nflverse.com/reference/load_rosters_weekly.html), 2026 weekly roster CSV, SHA256 `0e855206d2497b0f8a225c658706ee0a075e3911018d89e42198d959565b5055`. Exact unique current-week GSIS/name/team/position/status ACT for five distinct athletes / six Week 16 legs. ACT is roster status, not game-day active.
- [Giants official Week 16 injury report](https://www.giants.com/news/injury-report-statuses-for-giants-vs-lions), published Dec 26 21:00 UTC, modified 21:19:05.806 UTC, raw HTML SHA256 `240d1d6f3d9d4639ee630580b499e5b60476c9a01f828784b34b48291e02ae39`. Exact report, event and unique roster-bound named row: Cam Skattebo full practice, no game designation. Five other selections are missing explicit game-day availability; absence from report is not clearance.
- Read-only Vegas Quant canonical schedule export (256 rows, 2026 weeks 1–17) SHA256 `e9a497afa7cda310de17a47886097aa0dcebc8e7dbce7dee70e65625f8fd0457`; active leg export (eight rows, 11:23 UTC) SHA256 `07e964f5bed5672b09108407df0070a6509184539fd7128e5fdb5155d3e07694`. No source URLs or hashes returned to members.

| Exact NYG @ DET leg | Opponent rank (1 = least allowed) | Allowed / game (14 games) | Same-tier comparable appearances | Recent opportunities/appearance (5) |
|---|---:|---:|---:|---:|
| Gibbs 4+ receptions | 5/32 | 3.643 RB receptions | 3 | 5.4 targets |
| Gibbs 90+ rush yards | 17/32 | 96 RB rush yards | 4 | 21.8 carries |
| Skattebo 40+ rush yards | 3/32 | 68.643 RB rush yards | 4 | 14.8 carries |
| Nabers 50+ receiving yards | 20/32 | 152.357 WR receiving yards | 4 | 8.2 targets |
| Goff 225+ pass yards | 6/32 | 215.143 QB passing yards | 4 | 30.4 attempts |
| Williams 50+ receiving yards | 7/32 | 137 WR receiving yards | 4 | 6.6 targets |

Two future BAL @ CIN legs lack week-17 current roster coverage in this source snapshot;
no packet generated. Six records in `scripts/proposals/evidence/nfl-today-2026-12-28.json`
are **actual historical evidence at a stated cutoff**, not durable seed data, forecasts or live
records; expire at 19:29 UTC or kickoff, whichever first. Do not replay these after expiry.
The JSON includes the exact canonical and source game IDs, dates, values, prior ranks,
opportunity metrics and internal SHA receipts. It is not an automatic migration.

Proposed private store in the same standalone SQL file: typed records, RLS enabled,
no member table privileges, exact leg/game/market/name/GSIS/season/week/team/opponent/kickoff
binding; dated canonical history revalidated, newer packet invalidates prior even if newer
is unusable; expiry ≤8h/kickoff; only whitelisted rank, sample dates/numbers and finite status
tokens returned. No original source URLs, internal hashes, roster IDs or raw packet exposed.
The local typed record import uses `jsonb_populate_recordset` in disposable PGlite only.
An authorized operator can regenerate `--table-rows` output from reviewed fresh snapshots.
Do not apply this proposal or import any rows without owner and independent review.
No production ingestion transport, credentials, schedule or service grants are included.

Example (local inputs only):

```sh
python scripts/proposals/nfl-today-evidence.py --schedule schedule.json --legs active.json \
  --stats stats_player_week_2026.csv --rosters roster_weekly_2026.csv \
  --giants-report giants-injury.html --retrieved-at 2026-12-28T11:29:00Z --table-rows
python tests/nfl-today-evidence-test.py
node --import tsx --test tests/nfl-today.test.ts tests/nfl-today-chip.test.ts
```

**Quote currency is separate:** read-only comparison at 11:33 UTC found 6/6 exact quote
observations, 1/6 current original observation, 1/6 matching fresh current book row,
**0/6 pass both** (not the same leg); existing eight-hour rejection rule is unchanged.
A source-bound historical detail packet can be shown with an explicit quote gap even when
its immutable quote is stale, but status stays UNVERIFIED. With a current exact price and
the source-bound packet, a strict-quartile opponent (rank 1–8), ≥3 dated comparable
appearances and five recorded recent opportunities can emit CAUTION as a narrowly
defined historical warning. Explicit official adverse status is also caution. Middle/soft
matchups, unknown availability, inadequate role/rest/script/conditions and thin samples
are not positive verdicts. The positive/neutral policy and general event-specific official
active-status adapter still require independent review; these rows cannot support a
FAVORABLE or NEUTRAL release. The official report parser is deliberately scoped to this
observed report, no extrapolation to another opponent or week. Current live UI switch remains false.

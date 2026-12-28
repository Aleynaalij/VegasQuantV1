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

## December 28: revised evidence after Elo review #8149551777 (offline only)

The earlier 11:29 UTC rank results are **withdrawn** pending completeness: the old
producer could shrink its expected denominator by dropping canonical duplicates or
missing fixtures. None of the earlier ranks is release evidence. Rank-only CAUTION
is removed; descriptive context is not a forecast, EV, or success calibration.
No production mutation or UI activation is authorized.

### Independent fixture and participation coverage

The producer now requires independent weekly ESPN scoreboard event/season/week/sides,
explicit STATUS_FINAL and completed=true, and matching event IDs from the separate
nflverse schedule listing. Both manifests must agree on the expected weekly fixtures.
Every expected completed prior-week game must join exactly one canonical fixture by
event ID, team pair, week, and kickoff. Missing, duplicate, unknown/nonfinal or extra
canonical fixtures poison that week, even if 32 teams and ≥3 games remain. Current
game must also match a pregame scoreboard event; no lookahead into same-week results.
The final-source manifest is independent of the filtered canonical/stat rows.

Positive offensive snaps from nflverse/PFR snap counts crosswalk by exact historical
week/team/PFR ID to unique roster GSIS ID; duplicate or unknown skill participants
fail closed. Each position group must exactly match the independently observed positive-snap athlete set, with finite explicit market-stat values; an unmatched stat row (even zero) or missing participant fails. This is a strict coverage check on the available participation
feed, **not** proof that the snap-count publisher itself is exhaustive. Missing
played-zero stats are not imputed. The next stage must reconcile a complete event-level
play/boxscore inventory and participation before rank eligibility can be restored.

Fresh read-only Vegas Quant exports 12:08:47 UTC, assembled 12:09:56 UTC, same eight
active legs. ESPN weeks 1–15: 224/224 explicit finals; all 224 match both the
independent listing and canonical schedule. Week 16 has 15 finals and the still
pregame NYG–DET fixture and is excluded from week-16 rankings.

| Position | Explicit positive-snap group stat coverage | Incomplete team/game groups |
|---|---:|---:|
| QB | 438/448 | 10 |
| RB | 254/448 | 194 |
| WR | 209/448 | 239 |

Counts above are diagnostic exact participant/stat-row set coverage, not full participant
completeness or valid rank assertions. No rank in the new diagnostic batch passes
the all-team coverage rule. Six current-week roster/fixture-bound legs each have
five individually linked positive-opportunity appearances; zero complete matchup
records and zero admissible typed export rows. Two BAL/CIN legs lack week-17
scoreboard/current roster evidence. The batch is not an intake file or seed.

Both official club reports checked: Giants Dec 26 explicitly records Skattebo full
practice/no designation; Detroit Dec 26 reports designated players but none of the
selected Detroit athletes has an explicit entry. Absence is not clearance; no
game-day ACTIVE in any of six selections. Detroit walkthrough practice estimates
are not active status. No named teammate injury is transferred to another player.

Read-only exact quote recheck at 12:10 UTC: 6/6 exact stored observations, one
current original receipt and one current-book match on different legs, **0/6 both**.
No paid provider call, refresh, publication odds change or withdrawal relaxation.

### Reproducibility and private admission

The 24 raw source files are archived privately in the owner's source-receipt ZIP
(SHA256 `9abfc3db48d2ce9bbb0819907857886fdd957efdeab8f6b00430b4e443c54426`).
Repo `scripts/proposals/evidence/nfl-today-source-manifest-2026-12-28.json` lists
source/bytes/SHA256/capture file timestamps; SHA256
`b8615afaa8bd4b474b329a0c463a4f29c888e3034e84d5518e45fdd72d03cab7`.
The captured files can be reproduced byte-for-byte from that archive; source URLs
are mutable and hashes alone do not authenticate publishers. Assembly time is not
source publish time. Member JSON never includes URLs, hashes, raw snapshots or IDs.

The producer verifies all 24 input byte hashes, lengths and capture chronology
against this exact supplied manifest before typed output. A supplied manifest is
not independent approval. No collector can self-admit: the SQL proposal creates
an empty, separate reviewed-packet table with RLS and no app/member privileges.
The read projection requires a current admission matching the exact typed row
and source manifest hash, plus canonical past ID/date, raw sample athlete,
final attestation, team/opponent, exact sample ordinal/value/opportunities.
Any changed row, wrong same-week game, missing review, stale or superseded packet
fails closed. Final/participation attestations remain the independent reviewer's
responsibility after reproducing the archived bytes; no live writer or reviewer
role is implemented/granted. This is an intentionally offline proposal.

Reproduce from extracted archive folder (source-manifest.json is in the ZIP):
```sh
python scripts/proposals/nfl-today-evidence.py --schedule schedule.json --legs active.json \
  --stats weekly2026.csv --rosters roster2026.csv --source-schedule games-source.csv \
  --snap-counts snaps2026.csv --scoreboard-dir . --giants-report giants-injury.html \
  --lions-report lions-injury.html --retrieved-at 2026-12-28T12:09:56Z \
  --source-manifest source-manifest.json --table-rows
# Expected: []
python tests/nfl-today-evidence-test.py
node --import tsx --test tests/nfl-today.test.ts tests/nfl-today-chip.test.ts
```

### Remaining practical activation path

1. Offline reconstruct full position-specific stats from complete event boxscore/
   play-by-play and participation (including explicit played-zero) and reconcile
   source totals. Never infer a zero from a missing row; re-run all denominator
   and event/athlete negative controls. Obtain independently verified full ranks.
2. For both teams, after official event-specific active/inactive publication,
   validate exact event + unique stable roster identity and primary timestamps,
   current role, rest, material conditions; report unknown when unavailable.
   The two Saturday reports are retained as reports, not active lists.
3. Request separate owner authority for existing current exact-market quote
   refresh/readback through existing protected path. Do not rewrite published
   odds or use latest price to reclassify an immutable stale quote. No new spend.
4. Independently review deterministic threshold/comparable performance policy
   (rank stays descriptive); then review exact DB intake privileges, durable
   immutable source receipts and fresh evidence. Mike clears exact release;
   Claude activates only after reviewed DB apply and authenticated/guest controls.
   No favorable/neutral path, source writer, DB apply, UI switch or deployment now.

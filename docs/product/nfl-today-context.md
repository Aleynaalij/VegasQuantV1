# NFL L5 and TODAY: read-only data draft

Owner assignment: [Elo, #546](https://github.com/Aleynaalij/VegasQuantV1/pull/546#issuecomment-8125804854).
Base: `4398e547221e340a62d2bebb65ea8dfbee5b342d`.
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
| `source_observations`                                          | Exact game, book, provider market, Over, point = N - 0.5, price and observed timestamp; one matching observation/outcome required | Receipt ID/fingerprint/source/observed/recorded times; ambiguity fails closed                    |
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

Return: JSON array keyed by full identity, version, publication/expiry/kickoff, exact quote receipt count and optional receipt, and whitelisted scouting context. No raw candidate, prose blob, historical clear rate, edge, confidence, model field, comparable cleared count or unrelated account data is returned.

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

Read activation remains blocked. The revised projection whitelists scalar types and bounded string lengths, and suppresses credential-bearing/query-secret/private-host source links using a bounded public-host allowlist. Unknown hosts are omitted rather than normalized into a new URL. Fixture URLs are synthetic paths under an allowed host; tests do not fetch them.

The assessor now requires an explicit false withdrawal marker, observedAt <= recordedAt <= publication, and a matching exact current leg_book_prices row. Missing/different/stale current book price, same-time duplicate or contradictory market snapshots, and a later same-market snapshot invalidate quote currency. Publication receipts remain historical snapshots, never claimed executable book quotes.

Tests add nested scouting JSON and URL-secret omission, missing withdrawal state, pre-observation recording, same-time contradictory snapshots and changed current book price isolated by full leg key. These are proposed/local read-boundary tests, not hosted activation proof.

The product gap remains open: enabling a permanent all-Unverified UI does not complete the requested TODAY feature. A separate narrowly scoped evidence draft must preserve source-bound subject/roster identity, comparable game IDs/dates, timestamped primary availability and reviewed qualitative rules from existing datasets before positive labels or a live read can be released. Elo also supplied a Greg Dulcich played-zero/participation history regression for separate verification; it is not a confirmed live ingestion bug or authorization to rewrite results.

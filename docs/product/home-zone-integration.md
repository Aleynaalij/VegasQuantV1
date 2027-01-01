# Podcast-first Home / Zone — Codex integration draft
Base: `00809897bea2a3be463f46783f7ac3887bc189c3`; coordination #546 comments 8159923136, 8160682236, 8161686817, Claude ACK 8161952559. **Draft only**; no production changes, provider calls, media publication, schema application, or change to #587/#453. No existing presentation or runtime file modified. No claim of an integrated preview.

## Integration interface for Claude
- Home: `podcastHeroProps(currentHomePodcast())` supplies the exact hero prop `{src,captionsSrc,durationSec,title,episodeHref,muted:true,autoplay:true,playsInline:true}` or null. The default is null (omit hero; Board remains). `approvedHomeClip` accepts one independently cleared server-supplied current clip; validates a 30–60s duration, exact watch URL, required captions, approval/expiry, same-origin reserved media path. Metadata alone does not prove clearance or asset integrity; Elo must provide the authorized clip, captions, exact episode, duration, receipt/expiry and checked asset existence. Reserved paths are **not** implemented storage or public access grants. Owner update: autoplay the cleared clip muted and inline on page load, with captions, pause/play and explicit unmute. Respect reduced-motion/data preferences and browser autoplay refusal (manual play remains accessible); never start audible playback without user action. Keep fixed 16:9 landscape allocation, creator credit and fallback; no portrait autoplay, external player or fabricated poster. Claude owns mounted implementation and browser verification.
- Board: reuse `src/lib/home3.ts:134,245,256` (canonical board, preview, tally) and `src/components/home3/home3.tsx:132–156,1048–1059` (per-sport scoreboard reads, counts, search). Keep composite sport/game identity, actual observed prices, loading/error vs zero; no EV/probability inferred from price, no second fetch. Recheck mixed boards, missing odds, long names and no-clip state on integration branch. 
- Daily Cards: reuse the existing authorized `community_dealer_feed` / `community_feed` and exact server publisher ID (`src/components/community-feed.tsx:990–1045`); do not call an extra feed on drawer open. `dailyCards({state:"ready",publisherId,rows,complete},now)` projects current Eastern publication day, canonical IDs, type and link, no recommendation legs, exact author, no future rows or duplicate IDs. `complete` requires positive pagination/coverage evidence; bounded feeds must use false. Publication date is not data freshness: sourceFreshness remains unknown. Explicit recognized families: 3PT volume, matchup sheet, NHL chart, NFL WR/DVP. Generic automated cards are excluded until non-pick classification is verified (the generic marker also covers picks); do not claim full coverage. Unknown/stale/held cards do not become recommendations. Use loading/auth-required/error explicitly. Feed anchors match community-feed:825–826,1106,1387,1926; matchup sheet uses existing /nba/matchup-sheet/[id]. No change to existing archive or rendering.
- Bet of the Day: `betOfDay()` returns PASS; no verified candidate supplied, Oddsmaker stays HOLD. Do not convert popular posts or L5 to verified selection. 
- Featured trivia / this-or-that: `featuredView(rpcResponse,Date.now())` is a fail-closed view projection, not a database client. Pre-vote all counts, answer, source, explanations null. After vote only genuine server counts; expired/unavailable cannot vote. No points. Until database proposal is separately reviewed and installed in an authorized environment, hide/empty; no call to nonexistent RPC, fake poll/question or optimistic count. Existing composer/replies/moderation and ordinary votes stay on existing paths. No public poll data is seeded.
- Identity: `originalIdentityBadge(name,abbreviation)` uses supplied factual abbreviation or initials (no image requests).

## Private persistence proposal (NOT a migration)
Existing ordinary poll RPC (20261108162552) permits edits/toggles and returns totals pre-vote, no close time: don't repurpose. `scripts/proposals/zone-engagement.sql` creates separate private features, positive event/participant receipt rows, votes, unique feature/account keys. RLS enabled, no direct anon/auth access; private definer RPC and public invoker wrapper only, current auth.uid and existing age/member/reaction actor gates. Preview authoring/write role deliberately absent. No user/actor param; lock exact feature row before close/eligibility checks, transaction unique key, identical retry succeeds before close, alternative retry rejected. Distinct explicit ACTIVE participants must match event, option, team, evidence clock and expiry. No actual approved questions, official participant receipts, or live availability invalidation pipeline supplied: **not eligible for activation**. Independent review must establish trusted writer, revoke/update behavior, true concurrent two-session transaction tests, exact Supabase schema/RLS/roles, cache isolation and mounted UI. PGlite uses synthetic guards and schema (does not prove real RLS/auth integration); no real account or data accessed. Rollback before release: drop draft branch; no migrations applied.

## Route preservation
| Surface | Existing evidence / instruction |
|---|---|
| Builder / saved | `src/app/parlays/page.tsx:6,28–33`; keep /parlays, /parlays#saved, /parlays/tailed, /parlays?sport=soccer and saved IDs. `src/components/build-a-lay-board.tsx:277–301` uses sport/league URL; Claude adds Account entry only. |
| Legacy community | `src/app/community/page.tsx:14–25` build/saved redirect with encoded saved ID and anchor; don't blanket redirect or delete. |
| Shared slips | `docs/product/ux-journey-contracts.md`: account-scoped draft key, current catalog identity, confirmation read and explicit share only. |
| Research | `src/components/research/research-desk-shell.tsx:90–107,150–152` useSearchParams and history updates, `src/lib/desk-research-route.ts` canonical links including NBA r. namespace. Existing q, sport, market, split, team, sort preserved; shared filters not new data. Helper test exercises query merging; reload/back/forward still requires mounted check. |
| Records / account | `src/components/ui.tsx:378–390` owner-marked Records, Account; `src/components/admin-only.tsx:6–8`, `src/components/sport/sport-records.tsx:43–128` verified owner RPC gate and errors; Account resolves `/community/<username>` or `/membership` (`src/components/account-link.tsx:51,73`). Preserve current actual roles; no privilege expansion. |

## Read-only image rights inventory (partial, no assets cleared)
A CDN URL, publicly accessible file or user consent to one podcast does not establish commercial reuse of unrelated assets. Default to original VQ text badges for uncleared official/team/league/player/fighter art, including exports. Never fetch unknown rights art then merely hide it. No provider/media calls made.
| Existing source / surface | Finding and integration action |
|---|---|
| `src/components/team-logo.tsx:20–23`, `nba-team-logo.tsx:23–26`, `sport/sport-logo.tsx:17–19,74` | NFL/NBA/NHL/NCAA ESPN CDN team marks. No commercial receipt in inspected source; use abbreviations before fetch, not broken-image fallback. |
| `src/lib/zone-faces.ts:54,63,74`, `src/components/zone2/zone2-presentation.tsx:100` | ESPN NFL/NBA headshots and NHL assets mugs. Existing Face image is fetched; no clearance demonstrated. Use initials. |
| `src/lib/boxing-fighters.ts:243,357–365` | Commons metadata/license and file page checks exist; must validate exact file license, attribution, commercial use and personality rights before render/export; no blanket clearance. |
| `src/lib/cheat-sheet-export.ts:1–11,499`, `src/lib/dealer-card-image.ts`, `src/components/save-card-image.tsx` | Export paths need audit of actual embedded images, local fonts and source rights across member/guest and social/download routes. Not yet exhaustive. |
No rights decision for private podcast beyond owner-provided clip evidence. Remaining sitewide soccer/UFC/boxing, official league badges, public files, other export/social routes and actual browser request trace must be reviewed. Claude's initial Home badge is scoped, not proof of sitewide safe default.

## D1–D18 release matrix (initial static inspection, **not acceptance**)
VERIFIED_NO_OP = inspected baseline source and no change in this draft, not a mounted pass. FAIL means missing evidence or unknown definition, not necessarily a reproduced product defect. No release while any item lacks integrated evidence.
| Guard | State | Evidence / outstanding |
|---|---|---|
| D1 aliases | FAIL | sports.ts:44–58 canonical /nhl and /ncaab identified; legacy redirects not exercised. |
| D2 boxing stale TTL | FAIL | sport/boxing-desk.tsx:162–171 stale notice; full underlying TTL downgrade not executed. |
| D3 records auth/RLS/empty/error | VERIFIED_NO_OP | sport/sport-records.tsx:43–128; owner gate, RPC error and empty distinct; hosted RLS tests outstanding. |
| D4 membership failed check before billing | FAIL | membership.tsx:102–106 failed membership_status recorded; billing_order sequence and negative test unverified. |
| D5 support/report allowlist | VERIFIED_NO_OP | operations-support.ts:5–16 enumeration; report page delegates to existing safe component. Actual malformed request test pending. |
| D6 replay gate | FAIL | exact gate/roles and hosted evidence missing. |
| D7 not-found links | VERIFIED_NO_OP | app/not-found.tsx:7–24 canonical desk/home, Records AdminOnly. Mounted unknown routes pending. |
| D8 admin metrics | FAIL | actual metrics privilege/denial untested. |
| D9 paused picks copy | FAIL | exact guard not yet exercised. |
| D10 /parlays?sport=soccer | VERIFIED_NO_OP | build-a-lay-board.tsx:277–301 and current /parlays route unchanged; mounted account/guest after nav removal pending. |
| D11 sweat exact game/pick | VERIFIED_NO_OP | app/sweat/[id]/page.tsx:16–21 direct game first, legacy pick resolves game_id; no match notFound. Mounted examples pending. |
| D12 | FAIL | definition not supplied/verified. |
| D13 | FAIL | definition not supplied/verified. |
| D14 | FAIL | definition not supplied/verified. |
| D15 SEA-DEN fallback | FAIL | authoritative baseline stale fixture check not executed. |
| D16 | FAIL | definition not supplied/verified. |
| D17 | FAIL | definition not supplied/verified. |
| D18 support/account routing | VERIFIED_NO_OP | account-link.tsx:51,73 (profile/member route); support allowlist as D5. Mounted account switch pending. |

## Evidence and next gate
Local focused test: node --import tsx --test tests/home-zone-integration.test.ts (5/5), including disposable PGlite private vote rules; focused strict TypeScript check passed with fetched exact baseline dependencies and cached compiler. Full repo Verify/lint/build, current-base integration and mounted 390/430/1440 tests not run locally: only exact relevant files materialized. No physical iPhone claim. Need Claude exact draft head(s), collision list, approved test media or truthful no-clip preview, real member/guest/owner paths, source evidence and D definitions, rights safe-default trace, and independent Elo review before asking Mike for exact release approval. No DNS or env change required by this draft; any future media storage/DB apply is separately approved. Rollback: close draft/discard isolated integration branch, no production state touched.

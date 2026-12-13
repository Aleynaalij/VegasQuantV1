# VQ Contract Intelligence: discovery, architecture and Phase 2 build

**December 13 owner policy.** [Owner-directed assignments](../agents/owner-assignments.md) governs delegated tasks and the separate NFL reported tier. Existing registry requirements below apply to verified entries.

Status (2026-12-03): **registry live on production, empty.** The migration was applied to production on 2026-12-03 on the CEO's go (all seven tables RLS-on, nothing granted to anon, 0 rows). The migration file's header still says it is not applied; it is left unedited so the file stays byte-identical to what ran. No data subscription has been bought. Nothing publishes on its own: an admin publishes each verified record. The radar preview still runs on synthetic data.

What exists after this PR:

| Piece | File | State |
| --- | --- | --- |
| Registry schema, RLS, verification, audit log, review queue | `supabase/migrations/20261203120000_contract_intelligence.sql` | Tested in local Postgres (PGlite). **Applied to staging** (`caynldluziwrzmvuslzg`) and **production** (`uowearboulykfcwnuirn`) on 2026-12-03. |
| Calculation engine and radar | `src/lib/contract-intelligence.ts` | Done, unit-tested |
| Backtest framework | `src/lib/contract-backtest.ts` | Done, validated on synthetic seasons only |
| Synthetic demo data | `src/lib/contract-synthetic.ts` | Invented players and example.com sources |
| Admin-only preview (cards and radar) | `/admin/contract-intelligence` | Admin-gated, `noindex`, synthetic data |
| Admin entry and review queue | `/admin/contract-intelligence/registry`, `src/lib/contract-registry.ts` | Records player, contract, terms and source as the signed-in admin; starts unverified; Link a source, Publish, Unpublish, Void |
| Nightly NFL progress | `scripts/contract-progress/run.ts`, `src/lib/contract-progress.ts`, `.github/workflows/contract-progress.yml` | Least-privilege `contract_progress_writer` role, nflverse weekly stats, writes a snapshot only when a figure moved; logs counts only |
| Tests | `tests/contract-intelligence.test.ts`, `tests/contract-backtest.test.ts`, `tests/contract-progress.test.ts`, `tests/contract-registry.test.ts`, `tests/sql/contract-intelligence.mjs`, `tests/sql/contract-registry-flow.mjs` | Pass locally; CI workflow `contract-intelligence-check.yml` |

---

## 1. Existing architecture assessment

These parts are reused. No parallel systems were created.

- **Identity.** Players are keyed by the league's own id, never by name. For the NFL that is the GSIS id (`^\d{2}-\d{7}$`), the same key nflverse uses in `nfl_ngs_snapshots` and `src/lib/nfl-weekly-cards.ts`. For the NBA it is the NBA person id, the key `nba_player_results` and the props pipeline use. ESPN ids are stored as optional cross-references, matching `src/lib/nfl-portraits.json`.
- **Stats for progress.**
  - NFL: nflverse weekly player stats, already ingested for the Sunday cards (`scripts/nfl-weekly-cards/run.ts`, CC BY 4.0).
  - NBA: `nba_player_results` (box scores) and `nba-availability.ts` for who is out tonight.
  - Live games: `src/lib/live-game.ts` (ESPN summaries, already allowed on the network).
- **Access control.** The migration reuses `private.is_admin()` (which requires an MFA-verified session), `private.has_membership()`, `private.age_member_allowed()` and `private.immutable()`. It follows the same pattern as `nfl_ngs_snapshots`: RLS on, everything revoked from anon, members read through the membership and age gates, and the service role ingests.
- **Admin operations.** The preview lives at `/admin/contract-intelligence`, linked from the admin status bar beside Private Data Intelligence and Feed health. It uses the same `useIsAdmin` gate as Records.
- **Publication.** It follows the same rule as Matchup Intelligence and Zone automation: nothing reaches members without an explicit admin action, and the database enforces that rule.
- **Sportradar.** `src/lib/sportradar-nfl.ts` is a manual, admin-only preview path. Sportradar's NFL v7 Player Profile carries **base salary only**, with no incentive clauses ([Sportradar changelog](https://developer.sportradar.com/sportradar-updates/changelog/nfl-api-player-salary-info)). It can confirm a player's team and base salary, but it is not an incentive source.

Gaps found:
- There is no NFL season-to-date player stat table. Progress has to be built from nflverse weekly rows, which are already fetched, or from ESPN. This is a Phase 2b job; see §8.
- No contract data of any kind exists in the database today.

## 2. Contract data source and licensing matrix

| Source | What it has | Access | Licensing / terms | Use |
| --- | --- | --- | --- | --- |
| Team announcements and league transactions (NFL Football Operations, NBA.com) | Signings and sometimes headline terms; rarely incentive detail | Public | Public record; cite and link | Primary verification when they state terms |
| NFL CBA (Art. 13 §6) and NFL Football Operations contract-language guide | Rules: LTBE/NLTBE classification, prior-season basis, payment timing | Public | Public; cite | Rules engine (`cap_treatment`) ([NFL Ops](https://operations.nfl.com/inside-football-ops/nfl-operations/nfl-free-agency/contract-language), [CBA via OTC](https://overthecap.com/collective-bargaining-agreement/article/13/section/6/(c)(i)/)) |
| NBA CBA (2023) | Incentive rules: likely/unlikely, cap on incentives relative to salary | Public PDF | Public; cite | Rules engine. **The incentive-limit details are still to be checked against the CBA text.** |
| Credible journalists (e.g. CBS Sports "Agent's Take" incentive roundups, team beat writers) | Specific incentive thresholds and payouts for notable players | Public articles | Cite and link with a short excerpt (≤300 characters, enforced by the schema); no bulk copying | Main real-world source; two independent publishers count as corroborated ([example](https://www.cbssports.com/nfl/news/agents-take-inside-2025-performance-bonuses-for-sam-darnold-bradley-chubb-and-other-notable-nfl/)) |
| Spotrac | NFL incentive listings (public page `spotrac.com/nfl/contracts/incentives`), contract breakdowns | Website, some fields paywalled | **Not verified.** Its terms could not be read from this environment because the network policy blocks the host. Treat it as no automated access and no redistribution until a written license exists. | Licensing conversation only; no scraping |
| Over the Cap | NFL contracts, incentive tracker articles, CBA text | Website | **Not verified** (host blocked here). Same treatment as Spotrac. | Licensing conversation; CBA reading via its public pages |
| HoopsHype (Gannett) | NBA salaries; little incentive detail | Website | **Not verified** (host blocked). Gannett terms generally restrict commercial reuse. | Not planned |
| Sportradar (existing) | Base salary in Player and Team Profile | Licensed API (key configured for NFL) | Under the existing agreement; check whether the salary fields are covered by our tier | Team and salary cross-check only |
| SportsDataIO and similar | Salary data; incentives not confirmed | Commercial API | Its help center says betting-related products are not permitted ([source](https://sportsdata.io/help/data-rights-and-licensing-questions)) | Ruled out without legal review |

Bottom line: no source sells structured, licensed incentive data that we have confirmed. Phase 2 therefore runs on **admin-entered records from cited public reporting**. Each record has a URL, a retrieval time, a license basis (`cite_and_link`, `public_record` or `licensed_feed:<name>`) and an excerpt. Verification follows the rules in §4. We do not bypass paywalls and we do not scrape.

## 3. Technical architecture

```
Sources (cited URLs, retrieval time, license basis)
   │  admin entry now; licensed feed later (service role, unverified only)
   ▼
contract_sources ─┬─ contract_incentive_sources (supports / contradicts, ≤300-character excerpt)
                  │          │ trigger → verification derived, never typed in
contract_players ─ contracts ─ contract_incentives ──► contract_incentive_revisions (append-only)
                                    │
stat reconciliation (nflverse / NBA box scores) ──► contract_incentive_progress (append-only snapshots)
                                    │
                    src/lib/contract-intelligence.ts (pure: facts / calculations / projections / context)
                                    │
             radar + cards ──► admin preview now ──► member surface after approval (published rows only)
```

## 4. Database schema and migration plan

These are the tables in `20261203120000_contract_intelligence.sql`. Each one maps to a field in §5 of the directive.

- `contract_players`
  - Key: `(league, league_player_id)`, unique. The format is checked per league, so a name cannot be stored as an id.
  - `espn_id` is optional and unique per league.
- `contracts`
  - Columns: team, signed date, effective dates, status, `supersedes`, and the source.
  - A trigger refuses two overlapping *active* contracts for the same player. A superseding deal marks the old one `amended`, which stops stale contract assignments. Reactivating a replacement is checked against its predecessor like any other contract. Contract writes are serialized per player (row lock) and source-link changes per incentive, so concurrent writes cannot slip two overlapping contracts past the check or overwrite a contradiction with a stale verification. Both races were reproduced on Postgres 16 with two live sessions before the fix and do not occur after it.
- `contract_incentives`
  - **Terms:** season, category (all NFL and NBA categories in the directive), and measure (`total`, `per_game`, `percentage`, `award`, `team_outcome`).
  - **Values:** threshold, payout, tier and conditions (JSON). `team_dependent` and `cap_treatment` (LTBE/NLTBE/unknown) record what the payout depends on and how the cap counts it.
  - **Status and audit:** verification status, incentive status, `published`, `last_verified_at` and `revision`.
  - **Unknown values stay null.** CHECK constraints tie `threshold_disclosed` and `payout_disclosed` to whether the value is present.
  - A unique index on (contract, season, category, measure, threshold, tier) stops duplicates among non-voided rows, so a corrected record can replace a voided one.
- `contract_incentive_sources`
  - A link to a source with a stance (`supports` or `contradicts`) and an excerpt of up to 300 characters.
- `contract_incentive_revisions`
  - Written by a trigger on every insert and update, with the whole row before and after.
  - It cannot be changed or deleted.
- `contract_incentive_progress`
  - Point-in-time progress snapshots: `as_of`, stat value, games played and remaining, stat source, computed JSON.
  - It cannot be changed or deleted, and future `as_of` values are refused.
- `contract_review_queue` (a security-invoker view)
  - Every unpublished, non-voided incentive, plus published ones whose evidence is more than 14 days old, with a reason: `contradicted`, `needs_sources`, `stale`, `threshold_undisclosed` or `ready`.

**Verification is derived, never typed in:**
- `contradicted` if any linked source contradicts it.
- Otherwise `primary_verified` if a team, league or public-contract source supports it.
- Otherwise `corroborated` if two independent publishers support it.
- Otherwise `single_source` if one source supports it, and `unverified` if none does.
- Editing the status or `last_verified_at` directly is refused.
- `last_verified_at` is the newest retrieval among the supporting sources, not the moment a link was added. Re-linking old evidence cannot refresh a stale incentive; re-verifying means recording a fresh retrieval of a source and linking it.
- **Terms never change in place.** Contract, season, category, measure, threshold, payout, tier and conditions are fixed once recorded. A correction or amendment is a new incentive, and the old one is voided.

**Publishing rules, enforced in the database:**
- Only an admin can publish (MFA-verified `is_admin`).
- The incentive must be verified and checked within the last 14 days.
- The contract must be active, and the incentive must not be voided.
- A contradicting source unpublishes it automatically.
- When a contract stops being active (superseded, terminated or expired), its incentives are unpublished, and members never see incentives on an inactive contract.
- Members see a published row only while its verification is under 30 days old.
- The service role (ingestion) can add records and links but cannot publish.

**Migration plan**

| Step | What happens | Status |
| --- | --- | --- |
| 1 | Run the local PGlite test (`node tests/sql/contract-intelligence.mjs`), which also runs in CI | Done |
| 2 | Apply to the approved staging project and run the same assertions against it | **Done 2026-12-03** (CEO go). RLS on all seven tables, nothing granted to anon. A synthetic smoke test, rolled back, gave single_source → corroborated, refused a terms edit and a non-admin publish, and logged 3 revisions. No data left behind. The later overlap-guard fix (reactivating a replacement contract) was applied to staging the same day as `contract_overlap_guard_reactivation`, and it refuses that case there too. Row locks against concurrent writes (below) were applied as `contract_intelligence_row_locks`. |
| 3 | Apply to production | **Done 2026-12-03** (CEO go: "Ok let's do 1 and 2"). Applied the merged file as `contract_intelligence` (it already carries both staging patches). Verified read-only: RLS on all seven tables, anon has no select, the private contract functions are not executable by anon, 8 triggers, 0 rows. No test data was written to production. |

The migration only adds objects; it alters none of the existing tables. Rollback means dropping the seven tables, the view and the five `private.contract_*` functions. Nothing else depends on them.

**Retention.**
- Sources, revisions and progress are kept for the life of the product. They are the audit trail.
- Excerpts are capped at 300 characters.
- No personal data is stored beyond public player names and ids.

## 5. Intelligence calculation specification (`src/lib/contract-intelligence.ts`)

Every output is filed under exactly one heading, and the card keeps the headings apart.

- **Facts:** threshold, payout (null means "undisclosed"), current figure, games played and remaining, verification, sources.
- **Calculations**
  - *Season total:*
    - percent complete = current ÷ threshold
    - remaining = threshold − current
    - needed per game = remaining ÷ games left
  - *Season average:* needed per game = (threshold × (games played + games left) − season sum) ÷ games left.
  - *Rate (snap %, FG %):* the rate needed on remaining volume, assuming his season volume per game continues. The rate is capped at 100%; beyond that it is not attainable.
  - Every calculation lists its assumptions, for example "He plays all 2 remaining games."
- **Attainability** is one of: `achieved`, `no_longer_attainable` (no games left, or a rate above 100%), `beyond_season_best`, `above_season_average`, `within_season_average`, `not_statistical` (awards and team results) or `undisclosed`.
- **Projections** (labelled as statistical):
  - *Projected finish* = current + season average × games he is expected to be available for. An injury status of "out" removes the next game; "doubtful" and "questionable" scale it by 0.25 and 0.75.
  - *Resampled share* = the share of 10,000 seeded resamples of his own games this season that clear the threshold. It is reproducible.
- **Context:** season average, last-five average, best game, games at or above the needed figure, and the prop line comparison. The prop line note only says whether the amount he needs is above, or at or below, the line. There is no edge, pick or lean anywhere.
- **Integration points (Phase 2b, not wired yet):**
  - Opponent history from the props pipeline (`nba-props.ts` and the NFL defense-vs-position cards).
  - Availability from `nba-availability.ts` and the injuries table.
  - Remaining schedule difficulty from team metrics.
  - Each of these is added as a *context* field, never as a fact.

**Radar classes** (`RADAR_RULES`, in priority order, each with one written rule shown to readers):

| Class | Rule |
| --- | --- |
| Verification pending | Not verified per §4 (includes contradicted) |
| Incentive achieved | The threshold has been reached |
| No longer attainable | No games left, or a rate above 100% |
| Eligibility dependent | It pays on an award or team result, or the threshold is undisclosed |
| Within single-game range | A season total where what remains is no more than his best game this season; or an average or rate with one game left that his best game covers |
| Multiple games required | Everything else still open |

**Flags:**

| Flag | Rule |
| --- | --- |
| Milestone approaching | 85% or more complete |
| Multiple incentives active | Two or more active, verified incentives |
| Team result required | The payout also depends on a team result |
| Beyond season best | Each remaining game would have to beat his best game this season |
| Re-verify sources | Last verified more than 14 days ago |

Members never see "verification pending" entries.

The directive's worked example is reproduced in the tests exactly: 957 of 1,000 with two games left gives 95.7%, 43 remaining and 21.5 needed per game. The second card, 932 of 1,000 with three games left, gives 93.2%, 68 and 22.7.

## 6. Historical validation methodology (`src/lib/contract-backtest.ts`)

- **Question:** do players near a documented threshold produce, or get used, differently from comparable players who are not near one?
- **Point in time:**
  - At each game only earlier stats are used.
  - An incentive counts only if its source was published before that game. Records that would have qualified only with look-ahead are counted in `excludedForLookAhead` and excluded.
- **Treatment window:** from the first game where remaining ≤ 2 games at his season pace so far (with at least 4 baseline games), for a fixed horizon of weeks (default 2, `horizonWeeks`) whatever happens in them. The window deliberately does not stop when the threshold is crossed: a stop that depends on the outcome ends windows early after big games and extends them after small ones, which shows a spurious positive effect even when both groups produce identically.
- **Controls:** same-season players with no known incentive in that stat. Each gets a pseudo-threshold at the same multiple of his expected level as the treated player's real threshold is of his, and counts only if that pseudo-threshold would first have put him "near" on the same week, by the same game-by-game rule and with the same publication cutoff (so an incentive published mid-season keeps comparable controls). Treated players qualify after strong games, so without this entry rule regression to the mean reads as an effect. The expected level is a preseason expectation (`expectedPerGame`, e.g. last season's per-game average), because real thresholds are set against expectations; without it the first 4 games stand in. Controls are then observed over exactly the same weeks (a missed game is left out, never filled with a later one), each measured against his own pace. This cancels shared late-season effects such as weather, tanking, rest and playoff positioning.
- **Estimate:** difference in differences per player (window average minus his own baseline). Each control's change is taken as a share of his own baseline and applied to the treated player's baseline, so a shared proportional trend (say, everyone down 20% late in the year) cancels whatever the production levels; treated change minus that. Values are opponent-adjusted when a factor is supplied.
- **Uncertainty:** a cluster bootstrap that resamples players (by stable player id, so all of a player's seasons move together) independently in both groups and recomputes the matched control means on every draw (2,000 seeded draws) gives a 95% interval. The verdict is `no_measurable_difference` whenever the interval covers zero, and `insufficient_sample` below 5 distinct treated players or 2 distinct controls (player-seasons of the same player count once).
- **Synthetic validation (tests):**
  - With no true effect and a built-in late-season fade, the interval covers zero, while the naive before/after estimate is negative. This shows why the controls matter.
  - An injected effect of +15 per game is recovered within 8 to 22.
  - Look-ahead records are excluded.
  - Two cohorts with identical production (every combination of eight 0/200 games) show an effect of exactly 0. A stop-at-crossing window reported +38.55 on the same data.
  - The same cohorts with a 1,250 threshold, which only strong runs reach, also show exactly 0. Unmatched controls reported −12.61 (`lower_near_threshold`) there.
  - One treated and one control player repeated over five seasons is reported as one player each and `insufficient_sample` (it was five).
  - Controls at half the production with the same 20% late decline give an effect of 0 (raw differences said −10).
  - An incentive published between games 6 and 7 keeps its identical controls (it previously lost all of them).
  - Across 20 synthetic no-effect seasons, 18 report no measurable difference (about the 5% per side expected); a +15 effect is detected in 20 of 20.
- **Data the real run needs:** a preseason expectation for every player (prior-season per-game average), not only the incentive players.
- **Outcomes to run once real records exist:**
  - Production (yards, points, sacks).
  - Opportunity (targets, snaps, minutes, shot attempts, usage). The same function runs with `value` set to the opportunity stat.
  - Achievement rates against resampled-share predictions (a calibration check).
- **Limitations, stated up front:**
  - *Selection bias:* publicly reported incentives skew toward notable players.
  - *Small samples:* there are likely dozens of qualifying NFL cases a season, not hundreds.
  - *Survivorship:* players injured before the window drop out.
  - *Confounding:* coaching intent cannot be observed.
- **Value test:** contract context earns a place in models only if, out of sample, it improves error or calibration over the existing projections, such as the availability-adjusted props model. A significant backtest alone is not enough.
- **Status:** **not run on real data.** There is no licensed historical incentive dataset yet. Building one from cited public reporting, for example the annual incentive roundups for 2021–2025, is the first Phase 3 task.

## 7. Consumer UI

The admin preview at `/admin/contract-intelligence` follows the two mockups Mike shared.

- **Each card shows:**
  - League, team and season; the player and verification label; the potential bonus (green, or "Undisclosed"); and games remaining.
  - A progress bar with current vs threshold (an ARIA `progressbar`) and percent complete.
  - Remaining, needed per game, season and last-5 averages, next game, and prop line.
  - Flags.
- **A "Full analysis" disclosure** splits Verified facts, Calculations (with assumptions and the classification rule), Statistical projection, Context, and Sources with their dates.
- **The radar view** adds league filters, an **Admin / Member view** toggle (the member view hides pending entries), class counts, and a "How the radar classifies" panel.
- **Layout:** one column on phones, two on foldables and tablets, three on desktop, with no horizontal scroll. Checked at 390, 720 and 1280 px widths.
- **Visual identity:** black panels, green money and progress, gold for flags and actions. Every card carries the same disclaimer.

## 8. Automated ingestion and verification

| Stage | What runs | When |
| --- | --- | --- |
| Discovery | Admin entry form (Phase 4), or a licensed feed if one is signed. A feed adapter writes sources, players, contracts and **unverified** incentives as the service role; it cannot publish (enforced). | On new disclosures |
| Reconciliation | Nightly job (GitHub Actions, like `nfl-weekly-cards`) that reads nflverse weekly stats (NFL) and `nba_player_results` (NBA) and appends `contract_incentive_progress` rows | Nightly, plus once after each game day |
| Recompute | The engine computes the radar from the latest progress; status moves to `achieved` or `unattainable` with a revision row | After reconciliation |
| Staleness | Anything published that was last verified more than 14 days ago drops into the review queue as `stale`; after 30 days members stop seeing it (RLS) | Continuous (by the clock) |
| Contradictions | A contradicting source unpublishes at once and queues as `contradicted` | On link |
| Review | `/admin/contract-intelligence` reads `contract_review_queue`, and an admin publishes | Manual |
| Reports | A weekly internal summary: what's approaching, newly verified, and contradicted | Weekly |
| Notifications (proposal) | Members who follow a player get a push on *verified* events only (achieved, within single-game range), through the existing `notifications` and `push_subscriptions` tables and the admin approval path | After approval |

**Built (NFL progress):** `contract-progress.yml` runs nightly at 11:41 UTC once the repository variable `CONTRACT_PROGRESS_ENABLED` is `true` (off by default, so merging starts nothing), and on demand (season and dry-run inputs). It selects active incentives on active NFL contracts for the season in categories it can read from a weekly stat line (passing, rushing and receiving yards and TDs, receptions, sacks, interceptions, and combined tackles counted as solo plus with-assist plus assists; season totals only). It writes `stat_value`, `games_played` (games with a recorded statistic), `games_remaining` and the engine's calculations in `computed`. Games left are 17 less the games the contract's team has played (the contract names his current team, so a trade counts at once); regular season only. Games played, per-game averages, snap share, games started, rates, awards and team outcomes are skipped. nflverse has no row for a game in which a player recorded nothing, so appearances and averages can't be reconciled from it. They are skipped with a counted reason, never guessed. A snapshot is written only when the figures changed since the latest one. Input checks (Elo's review): the file must have every required column, and every row needs a game id, a known team, this season, a valid week and season type, numeric stats (no blank or NA), and no duplicate player-game rows. Otherwise the run stops with counts only. Rows with a blank player id (nflverse couldn't identify the player; 12 in the 2026 file) are left out and counted. A tracked player with no line in the data, or a contract team that isn't an nflverse code, is skipped rather than recorded as zero. The admin form rejects non-nflverse NFL team codes.

It connects as the least-privilege Postgres role `contract_progress_writer` (`supabase/migrations/20261203214117_contract_progress_writer.sql`), never the service role, and refuses to run as any other role. Approved by the CEO on #340 and applied to production on 2026-12-03 (verified: no login yet, not superuser, no RLS bypass, five column grants, five policies, no table-wide grants). It can read only the columns the job needs and insert nflverse progress; it cannot publish, update, delete, or read sources, revisions, payouts, names or other tables. Its tests (`tests/sql/contract-progress-writer.mjs`) run the job's exact SQL as the role, plus the negative cases.

The role has no login until the owner sets one (only after the pg_net fix below), out of band (Supabase SQL editor, never in a file, log or chat): `alter role contract_progress_writer login password '<generated>';`. The job then needs two repository secrets: `CONTRACT_PROGRESS_DATABASE_URL`, the session pooler string with user `contract_progress_writer.<project-ref>` and that password (URL-encoded), and, recommended, `CONTRACT_PROGRESS_DATABASE_CA`, the project's CA certificate (Database settings → SSL), so the server certificate is verified; without it the server must chain to a trusted system CA or the connection fails. The worker checks both session and effective roles and stops if it inherits access to the net schema, functions, tables or sequences. This check detects drift after provisioning. It does not authorize a login. Without the URL secret the job does nothing. With no tracked incentives it does nothing.

**Do not give the role a login yet.** On production the `pg_net` schema, its HTTP functions and its tables (`net.http_request_queue`, `net._http_response`) are granted to PUBLIC, Supabase's default. Several pg_cron jobs and private dispatcher functions queue requests whose `Authorization` headers carry keys from Vault, so any role that can log in could read those headers from the queue, and send its own requests. Today only `postgres` (already all-powerful) logs in from outside, so nothing is exposed; a writer login would be the first narrow login and would inherit this. The objects are owned by `supabase_admin`, so neither `postgres` nor the SQL editor can revoke the PUBLIC grants (tested in a rolled-back transaction on 2026-12-03: the revokes were silently ignored). Fix first, through Supabase support: revoke PUBLIC on schema `net`, its functions, tables and sequence, and grant them explicitly to `postgres`, `supabase_functions_admin` and `service_role` (every current caller runs as `postgres`: six pg_cron jobs and the `private.*` dispatchers). Then set the login.

NBA progress is not built yet.

**Built (admin entry):** `/admin/contract-intelligence/registry`. NFL contracts use nflverse team codes (KC, LA, LV), because the progress job matches games on them. The form checks the same rules as the database before it writes. The writes run in order (source, player, contract, incentive, link). A failure part-way leaves only unverified, unpublished rows, and the screen says which step failed.

Job logs print counts only (the repo is public). Rate limits are a one-request-per-second budget per host with backoff, the same pattern as `source-sync`.

## 9. Security and compliance assessment

- **RLS on all seven tables:**
  - Anon gets nothing.
  - Members get published, fresh, verified rows and only the rows behind them.
  - Admins get everything.
  - Service-role writes are guarded.
  - All of this is tested in `tests/sql/contract-intelligence.mjs`.
- **Least privilege:**
  - Members have no write grants.
  - Admins cannot delete incentives (they use status) and cannot edit sources (immutable).
  - Trigger functions are revoked from client roles.
- **Server-side authorization.** Publishing is enforced in a database trigger, so it holds whatever the client does.
- **Audit and attribution:**
  - Every incentive change is logged in an append-only table.
  - Every claim links to a source with its license basis.
- **Licensing:**
  - `license_basis` is required on every source.
  - Paywalled or unlicensed data is not ingested.
  - Excerpts are limited to 300 characters.
- **No credentials** are added or exposed, and no service-role keys are used in the browser.
- **Wording:** the engine and cards never say a player "will" reach or chase a number. A test fails on "edge", "lock" or "will reach/chase/hit". The disclaimer states that an incentive is context, not evidence of intent and not a betting edge.

## 10. Estimated costs

- **Infrastructure: negligible.**
  - Expected volume is hundreds of incentives a season and one progress row per incentive per game.
  - That is under 50k rows a year, well inside the current Supabase plan.
  - One nightly GitHub Actions job.
- **Data:**
  - Public reporting costs nothing beyond admin time, roughly 5–10 minutes per incentive to enter and verify.
  - Spotrac, Over the Cap and any commercial feed need a quote. No prices are assumed here.
  - **No purchase is made without CEO authorization.**
- **Admin time:** the main ongoing cost. Expect a burst in March (NFL signings) and July (NBA free agency), and weekly upkeep in season.

## 11. Phased roadmap

| Phase | Scope | State |
| --- | --- | --- |
| 1 Discovery | This document | Done in this PR |
| 2 NFL MVP | Registry, engine, radar, admin preview | **Built in this PR on synthetic data; migration awaiting approval** |
| 2b | Admin entry form; nightly NFL progress reconciliation from nflverse; review-queue screen | Next, after the migration is approved |
| 3 Historical validation | Build a 2021–2025 incentive set from cited public reporting; run the backtest on production and opportunity | Framework ready; data not yet collected |
| 4 Consumer experience | Member page, player-page and game-hub integration, notifications (verified events only) | **CEO decision 2026-12-03: ships as contract context without waiting for the backtest.** Edge labels still wait for it. |
| 5 NBA expansion | Games-played and minutes eligibility, awards, per-game averages (engine already supports per-game and rate measures) | After the NFL MVP |
| 6 Automation | Scheduled reconciliation, staleness alerts, weekly report, licensed feed adapter if signed | Ongoing |

## 12. Open questions and blockers

1. **NBA rules.** The 2023 CBA's incentive limits and likely/unlikely rules need confirming against the CBA text before NBA records are entered.
2. **Production migration.** Done 2026-12-03.
3. **Outreach to Over the Cap.** Recommended below; a person has to send it, and any paid license needs CEO authorization.

CEO decisions (2026-12-03):
- **Licensing: our recommendation, adopted.** Launch on cited public reporting only (team and league releases, named reporters), with a link and license basis on every record. This costs nothing, has no dependency, and is where incentives are first disclosed anyway. In parallel, approach **Over the Cap** first for a license (an independent, NFL-focused site, likelier to license on reasonable terms), and Spotrac only if that fails. No scraping or paywalled data meanwhile.
- **Staging: approved and applied** (see the migration plan). **Production: approved and applied** the same day, with the admin entry screen and nightly NFL progress job as the next build.
- **Members see incentive cards before the backtest.** The feature is unique, so it ships as contract context once verified records exist. What does not change: only published, verified, fresh records on active contracts reach members (enforced in the database); the facts / calculations / projections / context split and the disclaimer stay; and nothing is labelled a betting edge until the backtest independently shows one, as the directive requires.
- **Review:** the PR number is passed to Elo by the CEO.

Decisions made:
- Admin-entered records first rather than scraping.
- Verification is derived rather than chosen.
- Unknowns stay null.
- A single-game range is measured against the player's own best game, not a league constant.
- Projections are labelled and never feed a classification.

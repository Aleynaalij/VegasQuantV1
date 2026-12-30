import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
// The Zone's NFL This or That: receipted nflverse import (service only), a poll from each team's season
// leader who played the latest week, ESPN->nflverse team codes, voting only while ESPN's exact record
// says scheduled at our kickoff, closed for good at kickoff, grading only on ESPN's verified final for
// the exact game with stats loaded after it, unknown never 0, exact-side rows, bounded voids.
// Synthetic players, teams and ESPN ids only.
const db = new PGlite();
const ADMIN = "00000000-0000-4000-8000-0000000000ad";
const B = "00000000-0000-4000-8000-00000000000b"; // member
const C = "00000000-0000-4000-8000-00000000000c"; // member
const R = "00000000-0000-4000-8000-0000000000ee"; // restricted member
await db.exec(`create role anon; create role authenticated; create role service_role;
create schema private; create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table auth.users(id uuid primary key);
create function private.zone_dealer_publisher_id() returns uuid language sql stable as $$select '00000000-0000-4000-8000-0000000000de'::uuid where auth.uid() is not null$$;
grant execute on function private.zone_dealer_publisher_id() to authenticated;
insert into auth.users values ('${ADMIN}'),('${B}'),('${C}'),('${R}');
create table private.restricted(user_id uuid);
insert into private.restricted values ('${R}');
create table private.admins(user_id uuid);
insert into private.admins values ('${ADMIN}');
create function private.age_member_allowed() returns boolean language sql stable as $$select auth.uid() is not null$$;
create function private.community_reaction_actor_allowed() returns boolean language sql stable security definer set search_path='' as
 $$select auth.uid() is not null and not exists(select 1 from private.restricted where user_id=auth.uid())$$;
create function public.is_admin() returns boolean language sql stable security definer set search_path='' as
 $$select exists(select 1 from private.admins where user_id=auth.uid())$$;
grant usage on schema private, auth to authenticated, service_role;
grant execute on function private.age_member_allowed() to authenticated;
create table public.nba_games(id uuid primary key default gen_random_uuid(), provider_id text, slug text,
 away_team text, home_team text, away_abbreviation text, home_abbreviation text, tipoff timestamptz,
 tipoff_tbd boolean default false, season integer, season_type integer, status text);
create table public.nba_player_results(game_id uuid, athlete_id text, player text, team text, side text,
 played boolean, minutes integer, points integer, rebounds integer, assists integer, threes integer);
create table public.games(id uuid primary key default gen_random_uuid(), sport text, season integer, week integer,
 kickoff timestamptz, kickoff_tbd boolean not null default false, away_abbreviation text, home_abbreviation text,
 provider_id text, away_team text, home_team text);
create table public.source_observations(id uuid primary key default gen_random_uuid(), game_id uuid, provider text, kind text,
 source text, observed_at timestamptz, recorded_at timestamptz not null default now(), fingerprint text unique, payload jsonb);
create table public.feed_runs(id uuid primary key default gen_random_uuid(), provider text not null, status text not null,
 details jsonb not null default '{}', created_at timestamptz not null default now());`);
// Stand-ins for pg_cron and the feed vault; the jobs are recorded, not run.
await db.exec(`create schema cron; create table cron.jobs(name text, schedule text, command text);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$insert into cron.jobs values (n, s, c) returning 1::bigint$$;`);
for (const f of ["20261229002150_zone_daily_trivia_polls.sql", "20261229002605_zone_trivia_import_rpc.sql", "20261229004357_zone_daily_cards_hardening.sql", "20261229005904_zone_daily_cards_closure.sql", "20261229011054_zone_nfl_this_or_that.sql", "20261229011732_zone_daily_cards_uncertain_schedule.sql", "20261229011757_zone_nfl_uncertain_schedule.sql", "20261229012144_zone_nfl_playoff_weeks.sql", "20261229030000_zone_nfl_evidence_integrity.sql"])
  await db.exec(fs.readFileSync(`supabase/migrations/${f}`, "utf8"));
assert.deepEqual((await db.query("select name, schedule from cron.jobs order by name")).rows,
  [{ name: "zone-nfl-stats", schedule: "23 11 * * *" }, { name: "zone-poll-settle", schedule: "41 * * * *" }, { name: "zone-trivia-import", schedule: "17 10 * * 1" }]);


const as = async (uid, sql, params = [], role = "authenticated") => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid ?? ""}',false); set role ${role};`);
  try {
    return (await db.query(sql, params)).rows;
  } finally {
    await db.exec("reset role");
  }
};
const cards = (uid) => as(uid, "select public.zone_daily_cards() c").then((r) => r[0].c);
const vote = (uid, poll, opt) => as(uid, "select public.zone_poll_vote($1,$2) r", [poll, opt]).then((r) => r[0].r);
const { rows: [clock] } = await db.query(`select
 date_trunc('minute', least(now() + interval '3 hours', ((now() at time zone 'America/New_York')::date + 1)::timestamp at time zone 'America/New_York' - interval '1 minute')) kick,
 date_trunc('minute', least(now() + interval '3 hours', ((now() at time zone 'America/New_York')::date + 1)::timestamp at time zone 'America/New_York' - interval '1 minute')) > now() + interval '31 minutes' ok`);
// Kickoffs are whole minutes, as ESPN publishes them: now() + 3 hours alone carries seconds, which the
// kickoff check (rightly) rejects, so the test only passed in the 3 hours before Eastern midnight.
if (!clock.ok) { console.log("skip: within 31 minutes of Eastern midnight"); process.exit(0); }
const G = "00000000-0000-4000-8000-300000000001";
// Our schedule says WSH @ LAR (ESPN codes); nflverse files them as WAS and LA.
await db.exec(`insert into public.games(id, sport, season, week, kickoff, away_abbreviation, home_abbreviation, provider_id, away_team, home_team)
 values ('${G}', 'nfl', 2026, 8, '${new Date(clock.kick).toISOString()}', 'WSH', 'LAR', '9001', 'Harbor Sample', 'Summit Fixture')`);
// ESPN records bound to the exact game URL, as the desk's collector stores them.
const espnUrl = (pid) => `https://www.espn.com/nfl/game/_/gameId/${pid}`;
// One collector run: the record is stored once per fingerprint (a repeat stores nothing new), and the
// run lists the fingerprint it read for the game, as source-sync does.
const schedule = async (game, pid, name, kickoff, { flex = false, valid = true, url = espnUrl(pid) } = {}) => {
  const payload = JSON.stringify({ venue: "Sample Field", kickoff, time_valid: valid, status: { type: { name, state: name === "STATUS_SCHEDULED" ? "pre" : "post", completed: false }, isTBDFlex: flex } });
  const fp = createHash("sha256").update(url + payload).digest("hex");
  await db.query(`insert into public.source_observations(game_id, provider, kind, source, recorded_at, fingerprint, payload)
   values ($1, 'ESPN', 'schedule', $2, clock_timestamp(), $3, $4) on conflict (fingerprint) do nothing`, [game, url, fp, payload]);
  await db.query(`insert into public.feed_runs(provider, status, details, created_at) values ('ESPN', 'ok', $1, clock_timestamp())`,
    [JSON.stringify({ games: 16, mode: "scheduled refresh", schedule: { [pid]: fp } })]);
};
const final = (game, pid, away, home, a, b, { name = "STATUS_FINAL", teams = ["Harbor Sample", "Summit Fixture"] } = {}) => db.query(
  `insert into public.source_observations(game_id, provider, kind, source, recorded_at, payload) values ($1, 'ESPN', 'score', $2, clock_timestamp(), $3)`,
  [game, espnUrl(pid), JSON.stringify({ away: { team: teams[0], score: String(a) }, home: { team: teams[1], score: String(b) },
    status: { type: { name, state: name.startsWith("STATUS_FINAL") ? "post" : "pre", completed: name.startsWith("STATUS_FINAL"), shortDetail: "Final" } } })]);
const kickoffOf = async (id) => new Date((await db.query("select kickoff from public.games where id = $1", [id])).rows[0].kickoff).toISOString().replace(/:00\.000Z$/, "Z").replace(/\.000Z$/, "Z");

const row = (id, name, team, opp, week, pass, rush = 5, rec = 0, catches = 0) => ({ season: 2026, season_type: "REG", week,
  player_id: id, name, position: "QB", team, opponent: opp, game_key: `2026_0${week}_WAS_LA`,
  passing_yards: pass, rushing_yards: rush, receiving_yards: rec, receptions: catches });
const weeks = [1, 2, 3, 4, 5, 6, 7];
const rows = [
  ...weeks.map((w) => row("00-avery", "Avery Sample", "WAS", "LA", w, 250)),
  // Best average, but missed the latest week: not eligible.
  ...weeks.slice(0, 6).map((w) => row("00-star", "Star Sitter", "WAS", "LA", w, 320)),
  ...weeks.map((w) => row("00-blake", "Blake Fixture", "LA", "WAS", w, 230)),
  // Two games only: not eligible.
  ...[6, 7].map((w) => row("00-new", "Newly Signed", "LA", "WAS", w, 400)),
  // Three games, but two have no known passing figure: only one counts, so not eligible.
  ...[5, 6, 7].map((w) => row("00-unk", "Unknown Figure", "LA", "WAS", w, w === 7 ? 900 : null)),
];
const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();
const receipt = (role = "service_role", status = 200, requested_at = iso()) => as(null, "select public.zone_nfl_stats_receipt($1::jsonb) id", [JSON.stringify({
  season: 2026, requested_at, source_url: "https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_2026.csv",
  final_url: "https://release-assets.githubusercontent.com/sample", http_status: status, bytes: 1234,
  sha256: status === 200 ? "a".repeat(64) : null })], role).then((r) => r[0].id);
const complete = (rid, n, role = "service_role") => as(null, "select public.zone_nfl_stats_complete($1, $2) ok", [rid, n], role);
// Import a batch under a fresh (or given) receipt and close it with the stored count, as the job does.
const imp = async (r, role = "service_role", rid, { close = true } = {}) => {
  const id = rid ?? await receipt();
  const out = await as(null, "select public.zone_nfl_stats_import($1::jsonb, $2) n", [JSON.stringify(r), id], role);
  if (close && out[0].n > 0) await complete(id, out[0].n);
  return out;
};
await assert.rejects(receipt("anon"), /permission denied/);
await assert.rejects(receipt("authenticated"), /permission denied/);
await assert.rejects(imp(rows, "anon", 1), /permission denied/);
await assert.rejects(imp(rows, "authenticated", 1), /permission denied/);
await assert.rejects(as(B, "select * from private.zone_nfl_player_weeks"), /permission denied/);
await assert.rejects(as(B, "select * from private.zone_nfl_stat_receipts"), /permission denied/);
await assert.rejects(imp(rows, "service_role", 999), /Unknown receipt/, "no receipt, no import");
await assert.rejects(imp(rows, "service_role", await receipt("service_role", 404)), /Unknown receipt/, "a failed fetch imports nothing");
// The fetch start is checked against the database clock: not missing, malformed, future or stale.
for (const t of [null, "yesterday", iso(10 * 60000), iso(-10 * 60000)])
  await assert.rejects(receipt("service_role", 200, t), /Invalid fetch time/, `fetch time ${t}`);
// A batch closes only with the exact stored count, once; a closed receipt takes no more rows.
{
  const rid = await receipt();
  assert.equal((await imp(rows.slice(0, 3), "service_role", rid, { close: false }))[0].n, 3);
  await assert.rejects(complete(rid, 0, "anon"), /permission denied/);
  await assert.rejects(complete(rid, 0, "authenticated"), /permission denied/);
  await assert.rejects(complete(rid, 4), /Row count mismatch/);
  await assert.rejects(complete(rid, 0), /Row count mismatch/);
  assert.equal((await complete(rid, 3))[0].ok, true);
  await assert.rejects(complete(rid, 3), /Unknown receipt/, "closes once");
  await assert.rejects(imp(rows.slice(0, 3), "service_role", rid, { close: false }), /Unknown receipt/, "closed fetch takes no rows");
}
assert.equal((await imp(rows))[0].n, rows.length);
assert.equal((await imp(rows))[0].n, rows.length, "re-import updates in place");
assert.equal((await db.query("select count(*)::int n from private.zone_nfl_player_weeks")).rows[0].n, rows.length);
assert.equal((await db.query("select count(*)::int n from private.zone_nfl_player_weeks where player_id = '00-unk' and passing_yards is null")).rows[0].n, 2, "unknown stays NULL");
// Rows that do not match their own game key are skipped, not stored.
assert.equal((await imp([{ ...row("00-x", "Wrong Week", "WAS", "LA", 7, 1), week: 6 }, { ...row("00-y", "Other Team", "XYZ", "LA", 7, 1) },
  { ...row("00-z", "Post Regular", "WAS", "LA", 7, 1), season_type: "POST" }]))[0].n, 0);
// Rows from before receipts (stats coerced to 0) are never used.
await db.exec(`insert into private.zone_nfl_player_weeks(season, season_type, week, player_id, name, team, opponent, game_key, passing_yards)
 select 2026, 'REG', w, '00-legacy', 'Legacy Row', 'WAS', 'LA', '2026_0' || w || '_WAS_LA', 999 from generate_series(1, 7) w`);

// No ESPN schedule record for the game: no NFL poll.
assert.equal((await cards(B)).poll, null, "unknown ESPN status draws no poll");
// ESPN says scheduled at a different time: still none. Flex TBD: none.
await schedule(G, "9001", "STATUS_SCHEDULED", new Date(Date.parse(clock.kick) + 3600000).toISOString().replace(/\.\d{3}Z$/, "Z"));
assert.equal((await cards(B)).poll, null, "kickoff mismatch draws no poll");
await schedule(G, "9001", "STATUS_SCHEDULED", await kickoffOf(G), { flex: true });
assert.equal((await cards(B)).poll, null, "flex TBD draws no poll");
// A record for another ESPN game id does not count.
await schedule(G, "9001", "STATUS_SCHEDULED", await kickoffOf(G), { url: espnUrl("9999") });
assert.equal((await cards(B)).poll, null, "wrong ESPN game");
await schedule(G, "9001", "STATUS_SCHEDULED", await kickoffOf(G));
// A status that flips back (scheduled, flex, scheduled) stores no new record the second time; the run
// names the record it read, so the current one is known even though it is not the newest stored.
await schedule(G, "9001", "STATUS_SCHEDULED", await kickoffOf(G), { flex: true });
assert.equal((await db.query(`select private.zone_nfl_espn_scheduled('${G}') s`)).rows[0].s, false);
await schedule(G, "9001", "STATUS_SCHEDULED", await kickoffOf(G));
assert.equal((await db.query(`select private.zone_nfl_espn_scheduled('${G}') s`)).rows[0].s, true, "repeat record is current");
// A collector that has not seen the game in three hours is stale: no poll.
await db.exec(`update public.feed_runs set created_at = now() - interval '4 hours'`);
assert.equal((await cards(B)).poll, null, "stale ESPN schedule draws no poll");
// Runs that never list the game (or list no schedule) do not count either.
await db.exec(`insert into public.feed_runs(provider, status, details) values ('ESPN', 'ok', '{"games":16}'), ('ESPN', 'ok', '{"schedule":{"9999":"x"}}')`);
assert.equal((await cards(B)).poll, null, "runs without the game");
await schedule(G, "9001", "STATUS_SCHEDULED", await kickoffOf(G));

// The day's poll is NFL: passing yards is the only stat whose leaders clear the floor.
const c = await cards(B);
assert.equal(c.poll.sport, "nfl");
assert.match(c.poll.prompt, /^Who throws for more yards (tonight|today)\?$/);
assert.deepEqual(c.poll.options, [{ id: "a", name: "Avery Sample", detail: "WSH" }, { id: "b", name: "Blake Fixture", detail: "LAR" }]);
assert.equal(c.poll.counts, null, "no counts before voting");
const P = c.poll.id;
await vote(B, P, "a");
await vote(C, P, "b");
// A kickoff that turns TBD never allows a vote.
await db.exec(`update public.games set kickoff_tbd = true where id = '${G}'`);
await assert.rejects(vote(ADMIN, P, "a"), /Poll closed/, "TBD kickoff");
await db.exec(`update public.games set kickoff_tbd = false where id = '${G}'`);
// A stale collector (no run for the game in three hours) closes voting until it reports again.
await db.exec(`update public.feed_runs set created_at = now() - interval '4 hours'`);
await assert.rejects(vote(ADMIN, P, "a"), /Poll closed/, "stale ESPN schedule");
assert.equal((await db.query("select voting_closed_at from public.zone_polls")).rows[0].voting_closed_at, null);
await schedule(G, "9001", "STATUS_SCHEDULED", await kickoffOf(G));
// ESPN's latest record turning flex-TBD, or losing a valid time, closes voting.
await schedule(G, "9001", "STATUS_SCHEDULED", await kickoffOf(G), { flex: true });
await assert.rejects(vote(ADMIN, P, "a"), /Poll closed/, "ESPN flex TBD");
assert.equal((await db.query("select voting_closed_at from public.zone_polls")).rows[0].voting_closed_at, null);

// Kickoff closes voting for good: moving kickoff later afterwards does not reopen it.
await db.exec(`update public.games set kickoff = now() - interval '1 minute' where id = '${G}'`);
await assert.rejects(vote(ADMIN, P, "a"), /Poll closed/);
await cards(B);
assert.ok((await db.query("select voting_closed_at from public.zone_polls")).rows[0].voting_closed_at, "closure stamped");
await db.exec(`update public.games set kickoff = now() + interval '2 hours' where id = '${G}'`);
await schedule(G, "9001", "STATUS_SCHEDULED", await kickoffOf(G));
await assert.rejects(vote(ADMIN, P, "a"), /Poll closed/, "flex move does not reopen");
await db.exec(`update public.games set kickoff = now() - interval '3 hours' where id = '${G}'`);

const settle = () => db.query("select private.zone_poll_settle_due()");
const poll = async () => (await db.query("select status, result, result_note from public.zone_polls")).rows[0];
const reopen = () => db.exec("update public.zone_polls set status = 'open', result = null, result_note = null");
const ago = (span) => db.exec(`update public.games set kickoff = now() - interval '${span}' where id = '${G}'`);
const W8 = (pass, team = "WAS", opp = "LA", id = "00-avery", name = "Avery Sample") => ({ ...row(id, name, team, opp, 8, pass) });
// Week 8 stats exist for both players, but ESPN has no final: never grades; five days on, void.
await imp([W8(281), W8(244, "LA", "WAS", "00-blake", "Blake Fixture")]);
await settle();
assert.equal((await poll()).status, "open", "no ESPN final waits");
// A final for a different ESPN game id, or with other team names, does not count.
await db.query(`insert into public.source_observations(game_id, provider, kind, source, recorded_at, payload)
 select game_id, provider, 'score', $1, clock_timestamp(), jsonb_build_object('away', jsonb_build_object('team','Harbor Sample','score','20'),
  'home', jsonb_build_object('team','Summit Fixture','score','17'), 'status', jsonb_build_object('type', jsonb_build_object('name','STATUS_FINAL','state','post','completed',true)))
 from public.source_observations limit 1`, [espnUrl("9999")]);
await final(G, "9001", "", "", 20, 17, { teams: ["Other Away", "Other Home"] });
// An in-progress score is not a final.
await final(G, "9001", "", "", 10, 7, { name: "STATUS_IN_PROGRESS" });
await settle();
assert.equal((await poll()).status, "open", "partial, wrong-game and wrong-team scores never grade");
await ago("6 days");
await settle();
assert.deepEqual(await poll(), { status: "canceled", result: null, result_note: "No confirmed final, so the poll is void." });

// ESPN final in, but every stat row was loaded before it: waits (stats must post after the final).
await reopen();
await ago("1 day");
// A slow fetch that started before the final but finishes after it never grades.
const early = await receipt();
await final(G, "9001", "", "", 27, 20);
await imp([W8(281), W8(244, "LA", "WAS", "00-blake", "Blake Fixture")], "service_role", early);
await settle();
assert.equal((await poll()).status, "open", "stats loaded before the final do not grade");
// A fetch that started after the final but never closed its batch does not grade either.
await imp([W8(281), W8(244, "LA", "WAS", "00-blake", "Blake Fixture")], "service_role", undefined, { close: false });
await settle();
assert.equal((await poll()).status, "open", "an unclosed fetch does not grade");
await ago("6 days");
await settle();
assert.equal((await poll()).result_note, "No final stats, so the poll is void.");

// Loaded after the final: Avery's row, but Blake's is on the wrong side (filed for WAS): no line for Blake.
await reopen();
await ago("1 day");
await imp([W8(281), W8(244, "WAS", "LA", "00-blake", "Blake Fixture")]);
await settle();
assert.equal((await poll()).status, "open", "a wrong-side row waits");
await ago("3 days");
await settle();
assert.equal((await poll()).result_note, "Blake Fixture has no stat line, so the poll is void.");
// Blake's line with an unknown figure: waits two days, then voids; never graded as 0.
await reopen();
await ago("1 day");
await imp([W8(null, "LA", "WAS", "00-blake", "Blake Fixture")]);
await settle();
assert.equal((await poll()).status, "open", "unknown figure waits");
await ago("3 days");
await settle();
assert.equal((await poll()).result_note, "Blake Fixture has no confirmed figure for this stat, so the poll is void.");
// A true zero grades as zero.
await reopen();
await imp([W8(0, "LA", "WAS", "00-blake", "Blake Fixture")]);
await settle();
assert.deepEqual(await poll(), { status: "closed", result: "a", result_note: "Avery Sample 281, Blake Fixture 0 pass yds (nflverse weekly stats)" });
// Both real lines: settles with the numbers and the source.
await reopen();
await imp([W8(244, "LA", "WAS", "00-blake", "Blake Fixture")]);
await settle();
assert.deepEqual(await poll(), { status: "closed", result: "a", result_note: "Avery Sample 281, Blake Fixture 244 pass yds (nflverse weekly stats)" });
const after = await cards(C);
assert.deepEqual(after.poll.counts, { a: 1, b: 1 });
assert.equal(after.poll.result, "Avery Sample 281, Blake Fixture 244 pass yds (nflverse weekly stats)");
// ESPN finals that disagree (a correction with no provider time): never grades; void after five days.
await reopen();
await final(G, "9001", "", "", 27, 23);
await settle();
assert.equal((await poll()).status, "open", "conflicting finals wait");
await ago("6 days");
await settle();
assert.equal((await poll()).result_note, "The final score is in dispute, so the poll is void.");
// A postponed game voids.
await reopen();
await schedule(G, "9001", "STATUS_POSTPONED", await kickoffOf(G));
await settle();
assert.equal((await poll()).result_note, "The game did not happen, so the poll is void.");

// A day with no eligible NFL game falls back to NBA (no NBA games here, so no poll at all).
await db.exec(`delete from public.zone_poll_votes; delete from public.zone_polls; delete from public.source_observations; delete from public.games`);
assert.equal((await cards(B)).poll, null);

// Playoffs: ESPN restarts weeks (1 Wild Card ... 5 Super Bowl); nflverse continues them (19 ... 22).
const W18 = "00000000-0000-4000-8000-300000000018", WC = "00000000-0000-4000-8000-300000000019";
await db.exec(`delete from public.zone_polls;
 insert into public.games(id, sport, season, week, kickoff, away_abbreviation, home_abbreviation, provider_id, away_team, home_team) values
 ('${W18}', 'nfl', 2026, 18, now() - interval '9 days', 'HAR', 'SUM', '9018', 'Harbor Sample', 'Summit Fixture'),
 ('${WC}', 'nfl', 2026, 1, '${new Date(clock.kick).toISOString()}', 'WSH', 'LAR', '9019', 'Harbor Sample', 'Summit Fixture'),
 ('00000000-0000-4000-8000-300000000022', 'nfl', 2026, 5, now() + interval '30 days', 'HAR', 'SUM', '9022', 'A', 'B'),
 ('00000000-0000-4000-8000-300000000004', 'nfl', 2026, 4, now() + interval '25 days', 'AFC', 'NFC', '9004', 'A', 'B'),
 ('00000000-0000-4000-8000-300000000001', 'nfl', 2026, 1, now() - interval '120 days', 'HAR', 'SUM', '9001', 'A', 'B')`);
assert.deepEqual((await db.query(`select week, private.zone_nfl_week(id) w from public.games order by kickoff`)).rows.map((r) => [r.week, r.w]),
  [[1, 1], [18, 18], [1, 19], [4, 0], [5, 22]], "regular week 1 stays 1; Wild Card 19; Pro Bowl 0; Super Bowl 22");
await schedule(WC, "9019", "STATUS_SCHEDULED", await kickoffOf(WC));
const wc = (await cards(B)).poll;
assert.equal(wc.sport, "nfl", "Wild Card poll uses regular-season history");
assert.deepEqual(wc.options.map((o) => o.name), ["Avery Sample", "Blake Fixture"]);
await vote(B, wc.id, "b");
await db.exec(`update public.games set kickoff = now() - interval '4 hours' where id = '${WC}'`);
await final(WC, "9019", "", "", 13, 31);
await imp([{ ...row("00-avery", "Avery Sample", "WAS", "LA", 8, 199), week: 19, season_type: "POST", game_key: "2026_19_WAS_LA" },
  { ...row("00-blake", "Blake Fixture", "LA", "WAS", 8, 305), week: 19, season_type: "POST", game_key: "2026_19_WAS_LA" }]);
await settle();
assert.deepEqual(await poll(), { status: "closed", result: "b", result_note: "Avery Sample 199, Blake Fixture 305 pass yds (nflverse weekly stats)" }, "settles from nflverse week 19");
console.log("PASS zone NFL This or That: receipted service-only import, checked fetch start, closed batches, current ESPN record from a fresh collector run, unknown never 0, exact-game rows, ESPN-scheduled draw and voting, persisted kickoff closure, ESPN verified final, stats after final, bounded voids, playoff weeks");

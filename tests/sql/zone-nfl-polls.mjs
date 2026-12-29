import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
// The Zone's NFL This or That: nflverse import (service only), a poll from each team's season leader
// who played the latest week, ESPN->nflverse team codes, voting closed at kickoff for good, settle,
// late-load wait and bounded voids. Synthetic players only.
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
 kickoff timestamptz, kickoff_tbd boolean default false, away_abbreviation text, home_abbreviation text);`);
// Stand-ins for pg_cron and the feed vault; the jobs are recorded, not run.
await db.exec(`create schema cron; create table cron.jobs(name text, schedule text, command text);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$insert into cron.jobs values (n, s, c) returning 1::bigint$$;`);
for (const f of ["20261229002150_zone_daily_trivia_polls.sql", "20261229002605_zone_trivia_import_rpc.sql", "20261229004357_zone_daily_cards_hardening.sql", "20261229005904_zone_daily_cards_closure.sql", "20261229011054_zone_nfl_this_or_that.sql", "20261229011732_zone_daily_cards_uncertain_schedule.sql", "20261229011757_zone_nfl_uncertain_schedule.sql", "20261229012144_zone_nfl_playoff_weeks.sql"])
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
 least(now() + interval '3 hours', ((now() at time zone 'America/New_York')::date + 1)::timestamp at time zone 'America/New_York' - interval '1 minute') kick,
 least(now() + interval '3 hours', ((now() at time zone 'America/New_York')::date + 1)::timestamp at time zone 'America/New_York' - interval '1 minute') > now() + interval '31 minutes' ok`);
if (!clock.ok) { console.log("skip: within 31 minutes of Eastern midnight"); process.exit(0); }
const G = "00000000-0000-4000-8000-300000000001";
// Our schedule says WSH @ LAR (ESPN codes); nflverse files them as WAS and LA.
await db.exec(`insert into public.games(id, sport, season, week, kickoff, away_abbreviation, home_abbreviation)
 values ('${G}', 'nfl', 2026, 8, '${new Date(clock.kick).toISOString()}', 'WSH', 'LAR')`);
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
];
const imp = (r, role) => as(null, "select public.zone_nfl_stats_import($1::jsonb) n", [JSON.stringify(r)], role);
await assert.rejects(imp(rows, "anon"), /permission denied/);
await assert.rejects(imp(rows, "authenticated"), /permission denied/);
await assert.rejects(as(B, "select * from private.zone_nfl_player_weeks"), /permission denied/);
assert.equal((await imp(rows, "service_role"))[0].n, rows.length);
assert.equal((await imp(rows, "service_role"))[0].n, rows.length, "re-import updates in place");
assert.equal((await db.query("select count(*)::int n from private.zone_nfl_player_weeks")).rows[0].n, rows.length);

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

// Kickoff closes voting for good: moving kickoff later afterwards does not reopen it.
await db.exec(`update public.games set kickoff = now() - interval '1 minute' where id = '${G}'`);
await assert.rejects(vote(ADMIN, P, "a"), /Poll closed/);
await cards(B);
assert.ok((await db.query("select voting_closed_at from public.zone_polls")).rows[0].voting_closed_at, "closure stamped");
await db.exec(`update public.games set kickoff = now() + interval '2 hours' where id = '${G}'`);
await assert.rejects(vote(ADMIN, P, "a"), /Poll closed/, "flex move does not reopen");
await db.exec(`update public.games set kickoff = now() - interval '3 hours' where id = '${G}'`);

const settle = () => db.query("select private.zone_poll_settle_due()");
const poll = async () => (await db.query("select status, result, result_note from public.zone_polls")).rows[0];
const reopen = () => db.exec("update public.zone_polls set status = 'open', result = null, result_note = null");
// No stats for the game yet: waits; five days after kickoff: void.
await settle();
assert.equal((await poll()).status, "open");
await db.exec(`update public.games set kickoff = now() - interval '6 days' where id = '${G}'`);
await settle();
assert.deepEqual(await poll(), { status: "canceled", result: null, result_note: "No final stats, so the poll is void." });
// The game is loaded but one player is not (late load): waits two days, then voids with the name.
await reopen();
await imp([row("00-avery", "Avery Sample", "WAS", "LA", 8, 281)], "service_role");
await db.exec(`update public.games set kickoff = now() - interval '1 day' where id = '${G}'`);
await settle();
assert.equal((await poll()).status, "open", "late load waits");
await db.exec(`update public.games set kickoff = now() - interval '3 days' where id = '${G}'`);
await settle();
assert.equal((await poll()).result_note, "Blake Fixture has no stat line, so the poll is void.");
// Both lines in: settles with the numbers.
await reopen();
await imp([row("00-blake", "Blake Fixture", "LA", "WAS", 8, 244)], "service_role");
await settle();
assert.deepEqual(await poll(), { status: "closed", result: "a", result_note: "Avery Sample 281, Blake Fixture 244 pass yds" });
const after = await cards(C);
assert.deepEqual(after.poll.counts, { a: 1, b: 1 });
assert.equal(after.poll.result, "Avery Sample 281, Blake Fixture 244 pass yds");

// A day with no eligible NFL game falls back to NBA (no NBA games here, so no poll at all).
await db.exec(`delete from public.zone_poll_votes; delete from public.zone_polls; delete from public.games`);
assert.equal((await cards(B)).poll, null);

// Playoffs: ESPN restarts weeks (1 Wild Card ... 5 Super Bowl); nflverse continues them (19 ... 22).
const W18 = "00000000-0000-4000-8000-300000000018", WC = "00000000-0000-4000-8000-300000000019";
await db.exec(`delete from public.zone_polls;
 insert into public.games(id, sport, season, week, kickoff, away_abbreviation, home_abbreviation) values
 ('${W18}', 'nfl', 2026, 18, now() - interval '9 days', 'HAR', 'SUM'),
 ('${WC}', 'nfl', 2026, 1, '${new Date(clock.kick).toISOString()}', 'WSH', 'LAR'),
 ('00000000-0000-4000-8000-300000000022', 'nfl', 2026, 5, now() + interval '30 days', 'HAR', 'SUM'),
 ('00000000-0000-4000-8000-300000000004', 'nfl', 2026, 4, now() + interval '25 days', 'AFC', 'NFC'),
 ('00000000-0000-4000-8000-300000000001', 'nfl', 2026, 1, now() - interval '120 days', 'HAR', 'SUM')`);
assert.deepEqual((await db.query(`select week, private.zone_nfl_week(id) w from public.games order by kickoff`)).rows.map((r) => [r.week, r.w]),
  [[1, 1], [18, 18], [1, 19], [4, 0], [5, 22]], "regular week 1 stays 1; Wild Card 19; Pro Bowl 0; Super Bowl 22");
const wc = (await cards(B)).poll;
assert.equal(wc.sport, "nfl", "Wild Card poll uses regular-season history");
assert.deepEqual(wc.options.map((o) => o.name), ["Avery Sample", "Blake Fixture"]);
await vote(B, wc.id, "b");
await imp([{ ...row("00-avery", "Avery Sample", "WAS", "LA", 8, 199), week: 19, season_type: "POST", game_key: "2026_19_WAS_LA" },
  { ...row("00-blake", "Blake Fixture", "LA", "WAS", 8, 305), week: 19, season_type: "POST", game_key: "2026_19_WAS_LA" }], "service_role");
await db.exec(`update public.games set kickoff = now() - interval '4 hours' where id = '${WC}'`);
await settle();
assert.deepEqual(await poll(), { status: "closed", result: "b", result_note: "Avery Sample 199, Blake Fixture 305 pass yds" }, "settles from nflverse week 19");
console.log("PASS zone NFL This or That: service-only import, leader draw with team codes, persisted kickoff closure, settle, late-load wait, bounded voids, playoff weeks");

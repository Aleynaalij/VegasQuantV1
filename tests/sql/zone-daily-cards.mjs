import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
// The Zone's daily trivia and This or That: review queue, daily draw, generated NBA poll from
// season leaders who played last game, one answer/vote per member, no early reveal, settle/void,
// and no direct table access. Synthetic teams and players only.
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
 source text, observed_at timestamptz, recorded_at timestamptz not null default now(), fingerprint text, payload jsonb);
create table public.feed_runs(id uuid primary key default gen_random_uuid(), provider text not null, status text not null,
 details jsonb not null default '{}', created_at timestamptz not null default now());`);
// Stand-ins for pg_cron and the feed vault; the jobs are recorded, not run.
await db.exec(`create schema cron; create table cron.jobs(name text, schedule text, command text);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$insert into cron.jobs values (n, s, c) returning 1::bigint$$;`);
for (const f of ["20261229002150_zone_daily_trivia_polls.sql", "20261229002605_zone_trivia_import_rpc.sql", "20261229004357_zone_daily_cards_hardening.sql", "20261229005904_zone_daily_cards_closure.sql", "20261229011054_zone_nfl_this_or_that.sql", "20261229011732_zone_daily_cards_uncertain_schedule.sql", "20261229011757_zone_nfl_uncertain_schedule.sql", "20261229012144_zone_nfl_playoff_weeks.sql", "20261230191330_zone_nfl_evidence_integrity.sql"])
  await db.exec(fs.readFileSync(`supabase/migrations/${f}`, "utf8"));
assert.deepEqual((await db.query("select name, schedule from cron.jobs order by name")).rows,
  [{ name: "zone-nfl-stats", schedule: "23 11 * * *" }, { name: "zone-poll-settle", schedule: "41 * * * *" }, { name: "zone-trivia-import", schedule: "17 10 * * 1" }]);

// Six final games for each team; tonight's game tips 35+ minutes from now, same Eastern day.
const { rows: [clock] } = await db.query(`select
 (now() at time zone 'America/New_York')::date::text today,
 least(now() + interval '3 hours', ((now() at time zone 'America/New_York')::date + 1)::timestamp at time zone 'America/New_York' - interval '1 minute') tip,
 least(now() + interval '3 hours', ((now() at time zone 'America/New_York')::date + 1)::timestamp at time zone 'America/New_York' - interval '1 minute') > now() + interval '31 minutes' ok`);
const HAR = "Harbor Hawks", SUM = "Summit Peaks";
await db.exec(`insert into public.nba_games(id, away_team, home_team, away_abbreviation, home_abbreviation, tipoff, season, season_type, status)
 select ('00000000-0000-4000-8000-1000000000' || lpad(i::text, 2, '0'))::uuid,
  case when i % 2 = 0 then '${HAR}' else '${SUM}' end, case when i % 2 = 0 then 'Other A' else 'Other B' end,
  'X', 'Y', now() - (i || ' days')::interval, 2027, 2, 'STATUS_FINAL'
 from generate_series(1, 12) i;
insert into public.nba_games(id, away_team, home_team, away_abbreviation, home_abbreviation, tipoff, season, season_type, status)
 values ('00000000-0000-4000-8000-200000000001', '${HAR}', '${SUM}', 'HAR', 'SUM', '${new Date(clock.tip).toISOString()}', 2027, 2, 'STATUS_SCHEDULED');`);
// HAR: Star Sitter has the best average but sat the last game, so Jordan Tate leads.
// SUM: Jalen Booth leads. Bench players are below them.
await db.exec(`insert into public.nba_player_results(game_id, athlete_id, player, team, side, played, minutes, points, rebounds, assists, threes)
 select g.id, p.aid, p.name, p.team, 'away', not (p.aid = 's1' and g.tipoff = (select max(tipoff) from public.nba_games where away_team = '${HAR}' and status = 'STATUS_FINAL')),
  30, p.pts, p.reb, p.ast, p.thr
 from public.nba_games g
 join (values ('s1','Star Sitter','${HAR}',31,9,6,3), ('t1','Jordan Tate','${HAR}',25,8,5,3),
  ('h2','Harbor Bench','${HAR}',9,4,3,1), ('b1','Jalen Booth','${SUM}',22,7,7,2), ('m2','Summit Bench','${SUM}',8,4,3,1))
  p(aid, name, team, pts, reb, ast, thr) on g.away_team = p.team
 where g.status = 'STATUS_FINAL';
update public.nba_player_results set played = true, minutes = 30 where athlete_id <> 's1';
update public.nba_player_results set minutes = 0 where athlete_id = 's1' and not played;`);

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
const answer = (uid, day, choice) => as(uid, "select public.zone_trivia_answer($1,$2) r", [day, choice]).then((r) => r[0].r);

// 1. Signed out: nothing. No direct table access for members.
assert.deepEqual(await cards(null), { trivia: null, poll: null });
for (const t of ["zone_polls", "zone_poll_votes", "zone_trivia_questions", "zone_trivia_days", "zone_trivia_answers"])
  await assert.rejects(as(B, `select * from public.${t}`), /permission denied/, t);
await assert.rejects(as(B, "insert into public.zone_poll_votes values (gen_random_uuid(), $1, 'a')", [B]), /permission denied/);

// 2. This or That: generated from season leaders who played last game; counts hidden before voting.
let c = await cards(B);
if (!clock.ok) {
  assert.equal(c.poll, null, "too close to Eastern midnight for a game 30+ minutes out");
  console.log("skip: within 31 minutes of Eastern midnight, poll generation not testable");
} else {
  const poll = c.poll;
  assert.ok(poll, "poll created");
  assert.equal(poll.sport, "nba");
  assert.deepEqual(poll.options.map((o) => [o.id, o.name, o.detail]), [["a", "Jordan Tate", "HAR"], ["b", "Jalen Booth", "SUM"]]);
  assert.equal(poll.options[0].athleteId, undefined, "no internal ids sent");
  assert.equal(poll.counts, null);
  assert.equal(poll.mine, null);
  assert.equal(poll.status, "open");
  assert.match(poll.prompt, /^Who (scores|grabs|dishes|hits) more/);
  assert.equal((await cards(C)).poll.id, poll.id, "one poll per day");
  let s = await vote(B, poll.id, "a");
  assert.equal(s.mine, "a");
  assert.deepEqual(s.counts, { a: 1, b: 0 });
  s = await vote(B, poll.id, "b");
  assert.equal(s.mine, "a", "one vote, not changeable");
  assert.deepEqual((await vote(C, poll.id, "b")).counts, { a: 1, b: 1 });
  await assert.rejects(vote(R, poll.id, "a"), /Poll unavailable/);
  await assert.rejects(vote(C, poll.id, "c"), /Poll closed|Unknown poll option/);
  const G = "00000000-0000-4000-8000-200000000001";
  // Uncertain schedule: an unknown (NULL) status or a TBD tipoff never allows a vote.
  await db.exec(`update public.nba_games set status = null where id = '${G}'`);
  await assert.rejects(vote(ADMIN, poll.id, "a"), /Poll closed/, "unknown status");
  await db.exec(`update public.nba_games set status = 'STATUS_SCHEDULED', tipoff_tbd = true where id = '${G}'`);
  await assert.rejects(vote(ADMIN, poll.id, "a"), /Poll closed/, "TBD tipoff");
  await db.exec(`update public.nba_games set tipoff_tbd = false where id = '${G}'`);
  // The game is moved earlier and has tipped: voting closes at the game's real tipoff, even though
  // the poll's stored close is later; counts show to everyone.
  await db.exec(`update public.nba_games set tipoff = now() - interval '1 minute' where id = '${G}'`);
  await assert.rejects(vote(ADMIN, poll.id, "a"), /Poll closed/);
  assert.deepEqual((await cards(ADMIN)).poll.counts, { a: 1, b: 1 });
  // Back to later, but the game went live: still closed.
  await db.exec(`update public.nba_games set tipoff = now() + interval '2 hours', status = 'STATUS_IN_PROGRESS' where id = '${G}'`);
  await assert.rejects(vote(ADMIN, poll.id, "a"), /Poll closed/);
  // Closure is persisted: the game reverting to scheduled with a later tipoff cannot reopen voting.
  await cards(B);
  assert.ok((await db.query("select voting_closed_at from public.zone_polls")).rows[0].voting_closed_at, "closure stamped");
  await db.exec(`update public.nba_games set status = 'STATUS_SCHEDULED', tipoff = now() + interval '3 hours' where id = '${G}'`);
  await assert.rejects(vote(ADMIN, poll.id, "a"), /Poll closed/, "status reversal does not reopen");
  assert.deepEqual((await cards(C)).poll.counts, { a: 1, b: 1 }, "still closed for everyone");
  // Postponed: void at once.
  await db.exec(`update public.nba_games set status = 'STATUS_POSTPONED' where id = '${G}'`);
  assert.equal((await cards(B)).poll.status, "canceled");
  await assert.rejects(vote(ADMIN, poll.id, "a"), /Poll closed/);
  await db.exec(`update public.zone_polls set status = 'open', result_note = null;
   update public.nba_games set status = 'STATUS_IN_PROGRESS', tipoff = now() - interval '2 hours' where id = '${G}'`);
  // Live, no final yet: stays open (no result), no votes.
  assert.equal((await cards(B)).poll.status, "open");
  // Unknown status with box lines present: not final, so nothing settles.
  await db.exec(`update public.nba_games set status = null where id = '${G}';
   insert into public.nba_player_results(game_id, athlete_id, player, team, played, minutes, points, rebounds, assists, threes) values
   ('${G}','t1','Jordan Tate','${HAR}',true,34,20,6,4,2), ('${G}','b1','Jalen Booth','${SUM}',true,30,18,5,5,1)`);
  assert.equal((await cards(B)).poll.status, "open", "unknown status does not settle");
  await db.exec(`delete from public.nba_player_results where game_id = '${G}'; update public.nba_games set status = 'STATUS_IN_PROGRESS' where id = '${G}'`);
  // Final with a player who sat: void.
  await db.exec(`update public.nba_games set status = 'STATUS_FINAL' where id = '${G}';
   insert into public.nba_player_results(game_id, athlete_id, player, team, played, minutes, points, rebounds, assists, threes) values
   ('${G}','t1','Jordan Tate','${HAR}',true,34,20,6,4,2), ('${G}','b1','Jalen Booth','${SUM}',false,0,0,0,0,0)`);
  c = await cards(B);
  assert.equal(c.poll.status, "canceled");
  assert.match(c.poll.result, /Jalen Booth did not play/);
  // Both played: settled by the box score, whatever the stat.
  await db.exec(`update public.zone_polls set status = 'open', result_note = null;
   update public.nba_player_results set played = true, minutes = 33, points = 28, rebounds = 12, assists = 9, threes = 4
    where game_id = '${G}' and athlete_id = 'b1'`);
  c = await cards(B);
  assert.equal(c.poll.status, "closed");
  assert.match(c.poll.result, /^Jordan Tate \d+, Jalen Booth \d+ (PTS|REB|AST|3PM)$/);
  const { rows: [{ result }] } = await db.query("select result from public.zone_polls");
  assert.equal(result, "b");
  // Yesterday's poll still open after a late final: the hourly job settles it, no visitor needed.
  await db.exec(`update public.zone_polls set status = 'open', result = null, result_note = null, day = day - 1`);
  assert.equal((await db.query("select private.zone_poll_settle_due() n")).rows[0].n, 1);
  assert.equal((await db.query("select status from public.zone_polls")).rows[0].status, "closed");
  // A player with no box score line a day after the final: void, naming him.
  await db.exec(`update public.zone_polls set status = 'open', result = null, result_note = null;
   delete from public.nba_player_results where game_id = '${G}' and athlete_id = 'b1';
   update public.nba_games set tipoff = now() - interval '25 hours' where id = '${G}'`);
  await db.query("select private.zone_poll_settle_due()");
  assert.match((await db.query("select result_note from public.zone_polls")).rows[0].result_note, /^Jalen Booth has no confirmed box score line/);
  // Final with the player's line present but participation unknown: waits, then voids a day after tip.
  await db.exec(`update public.zone_polls set status = 'open', result_note = null;
   update public.nba_games set status = 'STATUS_FINAL', tipoff = now() - interval '2 hours' where id = '${G}';
   insert into public.nba_player_results(game_id, athlete_id, player, team, played, minutes, points, rebounds, assists, threes)
    values ('${G}','b1','Jalen Booth','${SUM}',null,null,null,null,null,null)`);
  await db.query("select private.zone_poll_settle_due()");
  assert.equal((await db.query("select status from public.zone_polls")).rows[0].status, "open", "unknown waits");
  await db.exec(`update public.nba_games set tipoff = now() - interval '25 hours' where id = '${G}'`);
  await db.query("select private.zone_poll_settle_due()");
  assert.match((await db.query("select result_note from public.zone_polls")).rows[0].result_note, /^Jalen Booth has no confirmed box score line/);
  // Played, but the stat itself is missing: same bounded void.
  await db.exec(`update public.zone_polls set status = 'open', result_note = null;
   update public.nba_player_results set played = true, minutes = 20, points = null, rebounds = null, assists = null, threes = null
    where game_id = '${G}' and athlete_id = 'b1'`);
  await db.query("select private.zone_poll_settle_due()");
  assert.match((await db.query("select result_note from public.zone_polls")).rows[0].result_note, /no confirmed box score line/);
  // Never final three days after tip: void.
  await db.exec(`update public.zone_polls set status = 'open', result_note = null, closes_at = now() - interval '4 days';
   update public.nba_games set status = 'STATUS_IN_PROGRESS', tipoff = now() - interval '4 days' where id = '${G}'`);
  await db.query("select private.zone_poll_settle_due()");
  assert.equal((await db.query("select result_note from public.zone_polls")).rows[0].result_note, "No final box score, so the poll is void.");
}

// 3. Trivia: nothing until an admin approves an imported question.
const qs = [
  { sport: "nba", prompt: "Sample question one: which sample team won?", choices: ["A", "B", "C", "D"], correct_index: 2,
    explanation: "Sample explanation.", source_label: "Open Trivia DB", source_url: "https://opentdb.com/", license: "CC BY-SA 4.0",
    origin: "opentdb", external_key: "otdb:1", status: "approved" },
  { sport: "nfl", prompt: "Sample question two: which sample QB?", choices: ["True", "False"], correct_index: 0,
    source_label: "Open Trivia DB", source_url: "https://opentdb.com/", license: "CC BY-SA 4.0", origin: "opentdb", external_key: "otdb:2" },
];
await assert.rejects(as(B, "select private.zone_trivia_import($1::jsonb)", [JSON.stringify(qs)]), /permission denied/);
const imp = (rows) => as(null, "select private.zone_trivia_import($1::jsonb) n", [JSON.stringify(rows)], "service_role").then((r) => r[0].n);
assert.equal(await imp(qs), 2);
assert.equal(await imp(qs), 0, "duplicates skipped");
await assert.rejects(imp([{ ...qs[0], external_key: "otdb:3", source_url: null }]), /check constraint/, "attribution required");
assert.equal((await cards(B)).trivia, null, "imported as pending, whatever the payload said");
await assert.rejects(as(B, "select public.zone_trivia_queue()"), /Admins only/);
await assert.rejects(as(B, "select public.zone_trivia_review(gen_random_uuid(), true)"), /Admins only/);
const queue = (await as(ADMIN, "select public.zone_trivia_queue() q"))[0].q;
assert.equal(queue.length, 2);
const first = queue.find((q) => q.prompt.startsWith("Sample question one"));
await as(ADMIN, "select public.zone_trivia_review($1, true)", [first.id]);
let t = (await cards(B)).trivia;
assert.equal(t.id, clock.today);
assert.equal(t.prompt, qs[0].prompt);
assert.deepEqual(t.choices, qs[0].choices);
assert.equal(t.answered, null);
assert.equal(JSON.stringify(t).includes("correct"), false, "answer not sent before answering");
assert.deepEqual(t.credit, { label: "Open Trivia DB · CC BY-SA 4.0", href: "https://opentdb.com/" }, "credit shown before answering");
await assert.rejects(answer(B, t.id, 7), /Unknown answer/);
await assert.rejects(answer(R, t.id, 1), /Trivia unavailable/);
t = await answer(B, t.id, 1);
assert.deepEqual(t.answered, { choice: 1, correct: 2, explanation: "Sample explanation.",
  source: { label: "Open Trivia DB · CC BY-SA 4.0", href: "https://opentdb.com/" } });
t = await answer(B, t.id, 2);
assert.equal(t.answered.choice, 1, "one answer, not changeable");
assert.equal((await cards(C)).trivia.answered, null, "another member's answer is not shown");
// The draw is fixed for the day even if more questions are approved.
await db.exec("update public.zone_trivia_questions set status = 'approved'");
assert.equal((await cards(C)).trivia.prompt, qs[0].prompt);
// Taken down after the draw: gone from The Zone at once, cannot be answered, answers kept.
await as(ADMIN, "select public.zone_trivia_review($1, false)", [first.id]);
assert.equal((await cards(C)).trivia, null);
assert.equal((await cards(B)).trivia, null);
await assert.rejects(answer(C, t.id, 0), /Trivia closed/);
assert.equal((await db.query("select count(*)::int n from public.zone_trivia_answers")).rows[0].n, 1, "answers kept");
await as(ADMIN, "select public.zone_trivia_review($1, true)", [first.id]);
// Import RPC: service role only.
await assert.rejects(as(B, "select public.zone_trivia_import('[]'::jsonb)"), /permission denied/);
assert.equal((await as(null, "select public.zone_trivia_import('[]'::jsonb) n", [], "service_role"))[0].n, 0);
// Closed for the day.
await db.exec("update public.zone_trivia_days set closes_at = now() - interval '1 minute'");
await assert.rejects(answer(C, t.id, 0), /Trivia closed/);
// Dealer identity comes from the registry; signed out gets none; anon cannot call it.
assert.equal((await as(B, "select public.zone_dealer_identity() id"))[0].id, "00000000-0000-4000-8000-0000000000de");
await assert.rejects(as(null, "select public.zone_dealer_identity()", [], "anon"), /permission denied/);
console.log("PASS zone daily cards: review queue, take-down, credit, daily draw, generated poll, game-checked votes, persisted closure, hourly settle/bounded void, Dealer identity, no direct access");

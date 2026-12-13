import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
import sql from "../../scripts/contract-progress/sql.ts";
const { TRACKED_SQL, LATEST_SQL, INSERT_SQL } = sql;
// Elo #340: the least-privilege progress writer (supabase/migrations/20261203214117_contract_progress_writer.sql)
// against the real migration. It can read what the
// job needs and insert nflverse progress; it cannot publish, update, delete, or read anything else.
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema private; create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function private.is_admin() returns boolean language sql stable as $$select false$$;
create function private.has_membership() returns boolean language sql stable as $$select false$$;
create function private.age_member_allowed() returns boolean language sql stable as $$select false$$;
create function private.immutable() returns trigger language plpgsql as $$begin raise exception 'Published records are immutable.'; end$$;
grant usage on schema private, auth to authenticated, anon, service_role;
grant execute on all functions in schema private, auth to authenticated, anon, service_role;
create table public.unrelated(id int); insert into public.unrelated values (1);`);
await db.exec(fs.readFileSync("supabase/migrations/20261203120000_contract_intelligence.sql", "utf8"));
await db.exec(fs.readFileSync("supabase/migrations/20261203214117_contract_progress_writer.sql", "utf8"));

// Seed one incentive as the owner (bypasses RLS).
const one = async (sql) => (await db.query(sql)).rows[0];
const src = (await one(`insert into public.contract_sources(url,publisher,kind,retrieved_at,license_basis) values('https://example.com/s','Synthetic Wire','journalist',now(),'cite_and_link') returning id`)).id;
const player = (await one(`insert into public.contract_players(league,league_player_id,display_name) values('nfl','00-0012345','Synthetic Receiver') returning id`)).id;
const contract = (await one(`insert into public.contracts(player_id,team,effective_from,effective_to,source_id) values('${player}','KC','2026-03-01','2028-02-28','${src}') returning id`)).id;
const inc = (await one(`insert into public.contract_incentives(contract_id,season,category,measure,threshold,threshold_disclosed) values('${contract}',2026,'receiving_yards','total',1000,true) returning id`)).id;

await db.exec(`set role contract_progress_writer`);
const ok = async (sql) => db.query(sql);
const refused = async (sql, re = /permission denied|row-level security/) => assert.rejects(db.query(sql), re);

// What the job needs works.
assert.equal((await ok(`select i.id, i.season, i.category, i.measure, i.threshold, c.team, c.status, p.league_player_id
 from public.contract_incentives i join public.contracts c on c.id=i.contract_id join public.contract_players p on p.id=c.player_id
 where i.incentive_status='active'`)).rows.length, 1);
await ok(`insert into public.contract_incentive_progress(incentive_id,as_of,stat_value,games_played,games_remaining,stat_source,computed)
 values('${inc}',now(),150,2,15,'nflverse','{}')`);
assert.equal((await ok(`select stat_value from public.contract_incentive_progress where incentive_id='${inc}' order by as_of desc limit 1`)).rows.length, 1);

// The job's exact statements, as the role.
assert.equal((await db.query(`select current_user as u`)).rows[0].u, "contract_progress_writer");
const tracked = (await db.query(TRACKED_SQL, [2026, ["receiving_yards"], ["total"]])).rows;
assert.equal(tracked.length, 1);
assert.equal(tracked[0].league_player_id, "00-0012345");
assert.equal((await db.query(TRACKED_SQL, [2027, ["receiving_yards"], ["total"]])).rows.length, 0);
// Later than the snapshot above, within the schema's five-minute clock allowance.
const t1 = new Date(Date.now() + 60000).toISOString(), t2 = new Date(Date.now() + 120000).toISOString();
await db.query(INSERT_SQL, [JSON.stringify([{ incentive_id: inc, as_of: t1, stat_value: 300, games_played: 4, games_remaining: 13, stat_source: "nflverse", computed: { season: 2026 } }])]);
await db.query(INSERT_SQL, [JSON.stringify([{ incentive_id: inc, as_of: t2, stat_value: 410.5, games_played: 5, games_remaining: 12, stat_source: "nflverse", computed: {} }])]);
const latest = (await db.query(LATEST_SQL, [[inc]])).rows;
assert.equal(latest.length, 1);
assert.equal(Number(latest[0].stat_value), 410.5);
await refused(INSERT_SQL.replace("$1::jsonb", `'${JSON.stringify([{ incentive_id: inc, as_of: new Date(Date.now() + 180000).toISOString(), stat_value: 1, games_played: 1, games_remaining: 1, stat_source: "manual_admin", computed: {} }])}'::jsonb`));

// Negative: no publishing or any other change to the registry.
await refused(`update public.contract_incentives set published=true where id='${inc}'`);
await refused(`update public.contract_incentives set incentive_status='voided' where id='${inc}'`);
await refused(`insert into public.contract_incentives(contract_id,season,category,measure) values('${contract}',2027,'receptions','total')`);
await refused(`update public.contracts set status='terminated' where id='${contract}'`);
await refused(`insert into public.contracts(player_id,team,effective_from,effective_to,source_id) values('${player}','KC','2030-03-01','2031-02-28','${src}')`);
await refused(`insert into public.contract_players(league,league_player_id,display_name) values('nfl','00-0099999','Someone Else')`);
// Negative: no edits or deletes of progress, and no other stat source.
await refused(`delete from public.contract_incentive_progress`);
await refused(`update public.contract_incentive_progress set stat_value=0`);
await refused(`insert into public.contract_incentive_progress(incentive_id,as_of,stat_value,games_played,games_remaining,stat_source)
 values('${inc}',now()+interval '1 minute',1,1,1,'manual_admin')`);
// Negative: no columns or tables it does not need.
await refused(`select payout_usd from public.contract_incentives`);
await refused(`select published from public.contract_incentives`);
await refused(`select display_name from public.contract_players`);
await refused(`select source_id from public.contracts`);
await refused(`select * from public.contract_sources`);
await refused(`select * from public.contract_incentive_sources`);
await refused(`select * from public.contract_incentive_revisions`);
await refused(`select * from public.contract_review_queue`);
await refused(`select * from public.unrelated`);
await refused(`select computed from public.contract_incentive_progress`);
// Negative: no sequence it was not given (the identity insert above needs none).
await db.exec(`reset role; create sequence public.other_seq; set role contract_progress_writer`);
await refused(`select nextval('public.other_seq')`);
// Simulate production-style drift without reading a request, response or credential.
const isolated = async () => (await one(sql.WRITER_GUARD_SQL)).isolated;
assert.equal(await isolated(), true);
await db.exec(`reset role; create schema net; create table net.queue(payload text);
  create sequence net.seq; create function net.example() returns int language sql as $$select 1$$;
  set role contract_progress_writer`);
assert.equal(await isolated(), false, "default function execution inherited via PUBLIC");
await db.exec("reset role; revoke execute on function net.example() from public; set role contract_progress_writer");
assert.equal(await isolated(), true);
for (const privilege of ["usage on schema net", "select on table net.queue", "insert(payload) on table net.queue", "usage on sequence net.seq"]) {
  await db.exec(`reset role; grant ${privilege} to public; set role contract_progress_writer`);
  assert.equal(await isolated(), false, privilege);
  await db.exec(`reset role; revoke ${privilege} from public; set role contract_progress_writer`);
  assert.equal(await isolated(), true);
}
console.log("contract progress writer: ok");

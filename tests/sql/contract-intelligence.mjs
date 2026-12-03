import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
// Contract Intelligence registry: verification comes from sources only, only admins publish verified
// and fresh incentives, members see published rows only, visitors and ingestion never publish,
// identities and contracts cannot collide, and every change is logged. Synthetic data throughout.
const db = new PGlite();
const ADMIN = "00000000-0000-4000-8000-0000000000ad";
const MEMBER = "00000000-0000-4000-8000-0000000000a1";
const STRANGER = "00000000-0000-4000-8000-0000000000b2";
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema private; create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table private.admin_users(user_id uuid primary key); insert into private.admin_users values ('${ADMIN}');
create table private.members(user_id uuid primary key); insert into private.members values ('${MEMBER}'),('${ADMIN}');
create function private.is_admin() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from private.admin_users where user_id=auth.uid())$$;
create function private.has_membership() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from private.members where user_id=auth.uid())$$;
create function private.age_member_allowed() returns boolean language sql stable as $$select auth.uid() is not null$$;
create function private.immutable() returns trigger language plpgsql as $$begin raise exception 'Published records are immutable.'; end$$;
grant usage on schema private to authenticated, anon, service_role; grant usage on schema auth to authenticated, anon, service_role;
grant execute on all functions in schema private to authenticated, anon, service_role;
grant execute on all functions in schema auth to authenticated, anon, service_role;`);
await db.exec(fs.readFileSync("supabase/migrations/20261203120000_contract_intelligence.sql", "utf8"));

const as = async (uid, role = "authenticated") =>
  db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid || ""}',false); set role ${role};`);
const one = async (sql) => (await db.query(sql)).rows[0];
const fails = async (sql, re) => {
  await assert.rejects(db.exec(sql), re);
};

// Admin records a synthetic player, a source and a contract.
await as(ADMIN);
const src = (await one(`insert into public.contract_sources(url,publisher,kind,retrieved_at,license_basis)
 values('https://example.com/synthetic-report','Synthetic Wire','journalist',now(),'cite_and_link') returning id`)).id;
const src2 = (await one(`insert into public.contract_sources(url,publisher,kind,retrieved_at,license_basis)
 values('https://example.org/second-report','Second Desk','journalist',now(),'cite_and_link') returning id`)).id;
const team = (await one(`insert into public.contract_sources(url,publisher,kind,retrieved_at,license_basis)
 values('https://example.net/team-release','Synthetic Team','team_announcement',now(),'public_record') returning id`)).id;
const player = (await one(`insert into public.contract_players(league,league_player_id,display_name) values('nfl','00-0099999','Synthetic Receiver') returning id`)).id;
await fails(`insert into public.contract_players(league,league_player_id,display_name) values('nfl','Synthetic Receiver','x y')`, /check/);
await fails(`insert into public.contract_players(league,league_player_id,display_name) values('nfl','00-0099999','Same Id Other Name')`, /unique|duplicate/);
const contract = (await one(`insert into public.contracts(player_id,team,effective_from,effective_to,source_id)
 values('${player}','DAL','2026-03-15','2028-03-14','${src}') returning id`)).id;
await fails(`insert into public.contracts(player_id,team,effective_from,effective_to,source_id)
 values('${player}','NYG','2027-03-15','2029-03-14','${src}')`, /Overlapping active contract/);

// A new incentive starts unverified; publishing it is refused until sources verify it.
await fails(`insert into public.contract_incentives(contract_id,season,category,measure,threshold,threshold_disclosed,published)
 values('${contract}',2026,'receiving_yards','total',1000,true,true)`, /starts unverified/);
const inc = (await one(`insert into public.contract_incentives(contract_id,season,category,measure,threshold,threshold_disclosed,payout_usd,payout_disclosed)
 values('${contract}',2026,'receiving_yards','total',1000,true,750000,true) returning id`)).id;
await fails(`insert into public.contract_incentives(contract_id,season,category,measure,threshold,threshold_disclosed)
 values('${contract}',2026,'receiving_yards','total',1000,true)`, /unique|duplicate/);
await fails(`update public.contract_incentives set verification_status='primary_verified' where id='${inc}'`, /derived from sources/);
await fails(`update public.contract_incentives set published=true where id='${inc}'`, /Only a verified/);

// Undisclosed values stay null; a disclosed flag cannot claim a value that is missing.
await fails(`insert into public.contract_incentives(contract_id,season,category,measure,threshold_disclosed)
 values('${contract}',2026,'receptions','total',true)`, /check/);
const undisclosed = (await one(`insert into public.contract_incentives(contract_id,season,category,measure,threshold,threshold_disclosed)
 values('${contract}',2026,'receptions','total',80,true) returning payout_usd, payout_disclosed`));
assert.equal(undisclosed.payout_usd, null);
assert.equal(undisclosed.payout_disclosed, false);

// One journalist: single-source. Two independent publishers: corroborated, publishable.
await db.exec(`insert into public.contract_incentive_sources(incentive_id,source_id,stance) values('${inc}','${src}','supports')`);
assert.equal((await one(`select verification_status from public.contract_incentives where id='${inc}'`)).verification_status, "single_source");
await fails(`update public.contract_incentives set published=true where id='${inc}'`, /Only a verified/);
await db.exec(`insert into public.contract_incentive_sources(incentive_id,source_id,stance) values('${inc}','${src2}','supports')`);
assert.equal((await one(`select verification_status from public.contract_incentives where id='${inc}'`)).verification_status, "corroborated");
await fails(`update public.contract_incentives set last_verified_at=now()-interval '1 day' where id='${inc}'`, /derived from sources/);

// Ingestion (service role, no user) can add records but never publish.
await as("", "service_role");
await fails(`update public.contract_incentives set published=true where id='${inc}'`, /Only an admin/);
await as(ADMIN);
await db.exec(`update public.contract_incentives set published=true where id='${inc}'`);

// Members read the published incentive and what it rests on; strangers and visitors read nothing.
await as(MEMBER);
assert.equal((await db.query(`select id from public.contract_incentives`)).rows.length, 1);
assert.equal((await db.query(`select id from public.contract_sources`)).rows.length, 2);
assert.equal((await db.query(`select id from public.contract_players`)).rows.length, 1);
assert.equal((await db.query(`update public.contract_incentives set payout_usd=1 where id='${inc}' returning id`)).rows.length, 0);
await fails(`insert into public.contract_sources(url,publisher,kind,retrieved_at,license_basis) values('https://x.com/a','Some One','journalist',now(),'cite_and_link')`, /row-level security/);
await as(STRANGER);
assert.equal((await db.query(`select id from public.contract_incentives`)).rows.length, 0);
await as("", "anon");
await fails(`select id from public.contract_incentives`, /permission denied/);

// A contradicting source pulls it from publication and into the review queue.
await as(ADMIN);
const contra = (await one(`insert into public.contract_sources(url,publisher,kind,retrieved_at,license_basis)
 values('https://example.com/correction','Third Desk','journalist',now(),'cite_and_link') returning id`)).id;
await db.exec(`insert into public.contract_incentive_sources(incentive_id,source_id,stance) values('${inc}','${contra}','contradicts')`);
const after = await one(`select verification_status, published, revision from public.contract_incentives where id='${inc}'`);
assert.equal(after.verification_status, "contradicted");
assert.equal(after.published, false);
assert.equal((await one(`select reason from public.contract_review_queue where id='${inc}'`)).reason, "contradicted");
// Removing the bad link and adding the team's own release verifies it from a primary source.
await db.exec(`delete from public.contract_incentive_sources where incentive_id='${inc}' and source_id='${contra}'`);
await db.exec(`insert into public.contract_incentive_sources(incentive_id,source_id,stance) values('${inc}','${team}','supports')`);
assert.equal((await one(`select verification_status from public.contract_incentives where id='${inc}'`)).verification_status, "primary_verified");

// Every change is in the revision log, which cannot be rewritten; sources and progress are immutable.
const revs = (await db.query(`select revision from public.contract_incentive_revisions where incentive_id='${inc}' order by revision`)).rows.map((r) => r.revision);
assert.deepEqual(revs, revs.map((_, i) => i + 1));
assert.ok(revs.length >= 5);
await fails(`update public.contract_incentive_revisions set after='{}' where incentive_id='${inc}'`, /.*/);
await fails(`update public.contract_sources set publisher='Edited' where id='${src}'`, /.*/);
await db.exec(`insert into public.contract_incentive_progress(incentive_id,as_of,stat_value,games_played,games_remaining,stat_source)
 values('${inc}',now(),957,15,2,'nflverse')`);
await fails(`insert into public.contract_incentive_progress(incentive_id,as_of,stat_value,games_played,games_remaining,stat_source)
 values('${inc}',now()+interval '1 day',960,16,1,'nflverse')`, /check/);

// A superseding deal marks the old one amended; incentives on an amended contract cannot be published.
const amended = (await one(`insert into public.contracts(player_id,team,effective_from,effective_to,source_id,supersedes)
 values('${player}','DAL','2026-09-01','2030-03-14','${team}','${contract}') returning id`)).id;
assert.ok(amended);
assert.equal((await one(`select status from public.contracts where id='${contract}'`)).status, "amended");
await fails(`update public.contract_incentives set published=true where id='${inc}'`, /not active/);

console.log("contract intelligence registry: ok");

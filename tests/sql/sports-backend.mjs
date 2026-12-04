import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;create schema auth;
grant usage on schema private,auth to anon,authenticated,service_role;
create table auth.users(id uuid primary key);create function auth.uid()returns uuid language sql as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
create function private.is_admin()returns boolean language sql as $$select current_setting('app.admin',true)='yes'$$;
create function private.has_membership()returns boolean language sql as $$select current_setting('app.member',true)='yes'$$;
create function private.age_member_allowed()returns boolean language sql as $$select current_setting('app.age',true)='yes'$$;
create function private.immutable()returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
create table public.feed_runs(provider text,status text,details jsonb,created_at timestamptz default now());
create table public.community_posts(user_id uuid,sport text,kind text,title text,body text,legs text[]);`);
await db.exec(readFileSync('supabase/migrations/20261031145407_multisport_backend.sql','utf8'));
await db.exec(readFileSync('supabase/migrations/20261031152818_multisport_publishing_access.sql','utf8'));
await db.exec(readFileSync('supabase/migrations/20261031180100_sports_result_retractions.sql','utf8'));
assert.equal((await db.query("select has_function_privilege('anon','public.sports_publish_selection(uuid,text,text,text)','execute') p")).rows[0].p,false);
const now=Date.now(),at=new Date(now).toISOString();
const body='{"fixture":true}',source={url:'https://example.invalid/fixture',body,sha256:createHash('sha256').update(body).digest('hex'),retrieved_at:at};
const game={sport:'nhl',provider_id:'123',slug:'sample',start_time:new Date(now+3600000).toISOString(),start_time_tbd:false,completed:false,away:{id:'a',provider_id:'1',name:'A'},home:{id:'b',provider_id:'2',name:'B'},source:{...source,body:undefined}};
const rpc=async(n,p)=>(await db.query(`select public.${n}($1) r`,[p])).rows[0].r;
await rpc('ingest_sports',{sport:'nhl',source,games:[game]});
const id=(await db.query('select id from public.sports_games')).rows[0].id;
const m={game_id:id,sport:'nhl',book:'FanDuel',market:'h2h',period:'full_game',selection:'A',player:null,athlete_id:null,side:'away',direction:null,line:null,odds:-110,observed_at:at,expires_at:new Date(now+1800000).toISOString(),settlement:'including_overtime_shootout',settlement_note:'Full game OT/SO',source:{...source,body:undefined}};
assert.equal((await rpc('ingest_sports',{sport:'nhl',source,markets:[m,m]})).markets_inserted,1);
await assert.rejects(rpc('ingest_sports',{sport:'ncaab',source,markets:[m]}),/Unknown market/);
await assert.rejects(rpc('ingest_sports',{sport:'nhl',source,markets:[{...m,market:'spreads'}]}),/Invalid/);
await assert.rejects(rpc('ingest_sports',{sport:'nhl',source:{...source,sha256:'0'.repeat(64)}}),/Invalid source/);
// Anonymous sees schedule, protected market arrays stay empty even though RPC itself is public.
await db.exec('set role anon');
const anon=(await db.query("select public.sports_game('nhl','sample') r")).rows[0].r;
assert.equal(anon.games.length,1);assert.equal(anon.markets.length,0);
await db.exec('reset role');await db.exec("set app.member='yes';set app.age='yes'");
await db.exec('set role authenticated');
const member=(await db.query("select public.sports_game('nhl','sample') r")).rows[0].r;assert.equal(member.markets.length,1);
assert.equal((await db.query("select has_function_privilege('authenticated','public.ingest_sports(jsonb)','execute') p")).rows[0].p,false);
await db.exec('reset role');
await assert.rejects(db.exec("update public.sports_markets set fingerprint='x'"),/immutable/);
// A source final is not recorded immediately; an unchanged later read and consistency are mandatory.
await db.exec("update public.sports_games set start_time=now()-interval '5 hours'");
const p={sport:'nhl',provider_id:'123',completed:true,status:'STATUS_FINAL',away_score:2,home_score:1,shootout:false,players:[{athlete_id:'1',player:'A1',side:'away',played:true,seconds:1200,goals:2,assists:0,points:2},{athlete_id:'2',player:'B1',side:'home',played:true,seconds:1200,goals:1,assists:0,points:1}],source};
assert.equal((await rpc('record_sport_result',p)).status,'CONFIRMING');
assert.equal((await rpc('record_sport_result',p)).status,'CONFIRMING');
const withdrawn={...p,completed:false,status:'STATUS_SUSPENDED',players:[]};
await db.exec("update private.sports_result_staging set first_seen_at=now()-interval '4 hours'");
assert.equal((await rpc('record_sport_result',withdrawn)).status,'NO_RESULT');
assert.equal((await db.query('select count(*)::int n from private.sports_result_staging')).rows[0].n,0);
assert.equal((await rpc('record_sport_result',p)).status,'CONFIRMING');
await db.exec("update private.sports_result_staging set first_seen_at=now()-interval '4 hours'");
assert.equal((await rpc('record_sport_result',p)).status,'FINAL');
const mid=(await db.query('select id from public.sports_markets')).rows[0].id;
assert.equal((await rpc('sports_grade_market',mid)),'WIN');
await db.exec("insert into auth.users(id) values('00000000-0000-4000-8000-000000000099')");
await db.query("insert into public.sports_selections(game_id,market_id,title,why,risk,author_id,expires_at,sources) values($1,$2,'SYNTHETIC test selection','Synthetic local fixture rationale','Synthetic local fixture risk','00000000-0000-4000-8000-000000000099',now()+interval '1 hour','[]')",[id,mid]);
assert.equal((await rpc('sports_records','nhl')).win,1);
const original=(await db.query('select fingerprint from public.sports_results')).rows[0].fingerprint;
await db.exec("update public.sports_result_progress set checked_at=now()-interval '1 day'");
assert.equal((await rpc('record_sport_result',withdrawn)).status,'CONFLICT');
assert.equal((await rpc('sports_grade_market',mid)),'PENDING');
assert.equal((await rpc('sports_records','nhl')).pending,1);
assert.equal((await db.query('select fingerprint from public.sports_results')).rows[0].fingerprint,original);
assert.equal((await db.query("select count(*)::int n from private.sports_result_corrections where payload->>'status'='STATUS_SUSPENDED'")).rows[0].n,1);
assert.equal((await db.query("select checked_at>now()-interval '1 minute' fresh from public.sports_result_progress")).rows[0].fresh,true);
assert.equal((await rpc('record_sport_result',withdrawn)).status,'CONFLICT');
assert.equal((await db.query('select count(*)::int n from private.sports_result_corrections')).rows[0].n,1);
assert.equal((await rpc('record_sport_result',p)).status,'CONFLICT');
const changed={...p,away_score:3,players:[{...p.players[0],goals:3,points:3},p.players[1]]};
assert.equal((await rpc('record_sport_result',changed)).status,'CONFLICT');assert.equal(await rpc('sports_grade_market',mid),'PENDING');
assert.equal((await rpc('record_sport_result',p)).status,'CONFLICT');
await assert.rejects(rpc('record_sport_result',{...p,away_score:4}),/conservation/);
// Budget reservations and collector leases are atomic and inaccessible to members.
assert.equal((await db.query("select public.sports_refresh_lease('nhl') b")).rows[0].b,true);
assert.equal((await db.query("select public.sports_refresh_lease('nhl') b")).rows[0].b,false);
await db.query("select public.sports_refresh_lease('nhl',true)");
for(let i=0;i<50;i++)assert.equal((await db.query("select public.sports_reserve_credits('nhl',3) b")).rows[0].b,true);
assert.equal((await db.query("select public.sports_reserve_credits('nhl',1) b")).rows[0].b,false);
await db.query("select public.sports_feed_checkpoint('ncaab','{\"credits_remaining\":999}'::jsonb)");
assert.equal((await db.query("select public.sports_reserve_credits('ncaab',2) b")).rows[0].b,false);
console.log('PASS sports backend: source hashes, sport boundaries, dedupe, role gates, immutability, confirmation, correction and grading');

// Upgrade the exact deployed writers with a synthetic current FanDuel SOG snapshot.
await db.exec(`
alter table auth.users add column deleted_at timestamptz, add column banned_until timestamptz, add column is_anonymous boolean default false;
create table auth.sessions(id uuid primary key,user_id uuid not null,not_after timestamptz);
create function auth.jwt() returns jsonb language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
`);
for (const version of [
 '20261103122858_sports_incomplete_final_pending',
 '20261204040000_member_prop_lays',
 '20261204050000_member_prop_lays_quote_time',
 '20261204060000_member_prop_lays_line_window',
 '20261204141000_multisport_member_prop_lays',
 '20261204230401_nhl_shots_on_goal',
]) await db.exec(readFileSync(`supabase/migrations/${version}.sql`,'utf8'));
const shotGame={...game,provider_id:'124',slug:'synthetic-sog'};
await rpc('ingest_sports',{sport:'nhl',source,games:[shotGame]});
const shotId=(await db.query("select id from public.sports_games where provider_id='124'")).rows[0].id;
const shot={...m, game_id:shotId, market:'player_shots_on_goal', selection:'Fixture skater', player:'Fixture skater',athlete_id:'1',side:null, direction:'Over',line:2.5,settlement:'skater_stats_excluding_shootout'};
const goal={...shot,market:'player_goals',line:0.5};
const ingestQuotes=(markets)=>rpc('ingest_sports',{sport:'nhl',source,markets});
await assert.rejects(ingestQuotes([{...shot,book:'DraftKings'}]),/Invalid/);
await assert.rejects(ingestQuotes([{...shot,direction:'Yes'}]),/Invalid/);
assert.equal((await ingestQuotes([shot,goal])).markets_inserted,2);
const who='00000000-0000-4000-8000-000000000099', sid='00000000-0000-4000-8000-000000000098';
await db.query("insert into auth.sessions values($1,$2,now()+interval '2 minutes')",[sid,who]);
async function asShot(){
 await db.exec('reset role');
 await db.query("select set_config('app.uid',$1,false),set_config('request.jwt.claims',$2,false)",[who,JSON.stringify({session_id:sid})]);
 await db.exec("set app.member='yes';set app.age='yes';set role authenticated");
}
const selected={sport:'nhl',game_id:shotId,market:shot.market,player:shot.player,side:'over',line:shot.line};
const both=[selected,{...selected,market:goal.market,line:goal.line}];
const saveShot=()=>db.query("select public.create_member_prop_lay('SOG fixture',$1::jsonb) id",[JSON.stringify(both)]);
await asShot();
await assert.rejects(saveShot(),/Both current shots-on-goal prices/);
await db.exec('reset role');
assert.equal((await ingestQuotes([{...shot,direction:'Under',odds:-102}])).markets_inserted,1);
await asShot();
const saved=(await saveShot()).rows[0].id;
const slip=(await db.query("select legs from public.member_prop_lays where id=$1",[saved])).rows[0].legs;
assert.equal(slip[0].market,'player_shots_on_goal');
assert.equal(slip[0].price,-110);
await db.exec('reset role');
await ingestQuotes([{...shot,odds:120}]); // two competing Over prices from one provider timestamp
await asShot();
await assert.rejects(saveShot(),/Both current shots-on-goal prices/);
await db.exec('reset role');
const reserve=async (sport,cost)=>(await db.query('select public.sports_reserve_credits($1,$2) b',[sport,cost])).rows[0].b;
await db.exec("update private.sports_feed_settings set daily_reserved=146 where sport='nhl'");
assert.equal(await reserve('nhl',4),true);
assert.equal(await reserve('nhl',1),false);
assert.equal(await reserve('ncaab',4),false);
assert.equal(await reserve('nhl',5),false);
const qm=(await db.query("select id from public.sports_markets where payload->>'market'='player_shots_on_goal' limit 1")).rows[0].id;
assert.equal(await rpc('sports_grade_market',qm),'PENDING');
await db.exec(readFileSync('supabase/rollback/20261204230401_nhl_shots_on_goal.sql','utf8'));
await asShot();
await assert.rejects(saveShot(),/not valid/);
assert.equal((await db.query('select count(*)::int n from public.member_prop_lays where id=$1',[saved])).rows[0].n,1);
console.log('PASS NHL SOG: exact paired ingest and Save, duplicates denied, limits maintained, rollback preserves history.');
await db.close();

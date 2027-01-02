// Independent real PG16 concurrent-transaction acceptance; local disposable
// service only. Do not point at an existing database. The workflow destroys
// its temporary PG service after this step. No Stripe/network access.
import pg from "pg";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
const config={host:"127.0.0.1",port:5432,database:"vq_billing_fixture",user:"postgres",password:"vq_fixture_only",ssl:false};
const admin=new pg.Client(config), a=new pg.Client(config), b=new pg.Client(config);
const source=name=>readFileSync(new URL("../../supabase/migrations/"+name,import.meta.url),"utf8");
const digest=body=>createHash("sha256").update(body).digest("hex");
const raw=sql=>admin.query(sql);
const q=async(sql,args=[])=>(await admin.query(sql,args)).rows;
const one=async(sql,args=[])=>(await q(sql,args))[0];
const U=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const orderSql="select public.billing_order_v2($1,$2,'monthly',now()+interval '32 days',500) v";
const syncSql="select public.billing_subscription_sync($1::jsonb)";
const releaseSql="select public.billing_checkout_release_expired_v2($1,$2,$3,$3) v";
const invoice=(order,name)=>JSON.stringify({
 order_id:order,id:"sub_"+name,customer_id:"cus_"+name,status:"active",cancel_at_period_end:false,
 invoice_id:"in_"+name,amount_paid:500,payment_intent:"pi_"+name,
 period_end:new Date(Date.now()+30*86400000).toISOString(),event_id:"evt_"+name,event_type:"invoice.paid",
});
const begin=async client=>{await client.query("begin");await client.query("set local role service_role; set local lock_timeout='8s'; set local statement_timeout='12s'");};
async function waitBlocked(){
 for(let tries=0;tries<100;tries++){
  const state=await one("select $1::integer=any(pg_blocking_pids($2)) blocked",[a.processID,b.processID]);
  if(state.blocked)return;
  await new Promise(r=>setTimeout(r,25));
 }
 throw Error("Expected concurrent transaction to wait on first user's lock");
}
async function second(sql,args){
 await begin(b);
 // Attach error handler before inspecting the server-side lock.
 const result=b.query(sql,args).then(v=>({ok:true,rows:v.rows}),e=>({ok:false,error:e}));
 await waitBlocked();
 await a.query("commit");
 const observed=await result;
 await b.query(observed.ok?"commit":"rollback");
 return observed;
}
async function seedUser(id){await q("insert into auth.users(id,email_confirmed_at,created_at) values($1,now(),now()-interval '60 days')",[id]);}
async function stale(id,user,checkout){await q("insert into private.billing_orders(id,user_id,plan,amount,expires_at,created_at,checkout_id) values($1,$2,'monthly',500,now()+interval '32 days',now()-interval '32 minutes',$3)",[id,user,checkout]);}
let connected=[];
try{
 await admin.connect();connected.push(admin);
 const guard=await one("select current_database() db,current_user usr,current_setting('server_version_num')::int version,to_regnamespace('private') p,to_regnamespace('auth') a");
 assert.equal(guard.db,"vq_billing_fixture");assert.equal(guard.usr,"postgres");assert.equal(Math.floor(guard.version/10000),16);
 assert.equal(guard.p,null);assert.equal(guard.a,null,"fresh disposable database required");
 await raw("begin");
  await raw(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema private; create schema auth;
    grant usage on schema private,auth to anon,authenticated,service_role;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
    create table auth.users(id uuid primary key, email_confirmed_at timestamptz, created_at timestamptz not null default now(), is_anonymous boolean default false);
    create table private.admin_users(user_id uuid primary key references auth.users(id));
    create function private.is_admin() returns boolean language sql stable security definer set search_path='' as $$select false$$;
    create table public.challenges(id uuid, number integer,status text,current_stage integer,balance_cents integer);
    create table public.challenge_stages(id uuid,challenge_id uuid,game_id uuid,stage_number integer,status text);
    create table public.games(id uuid,kickoff timestamptz);
    create table public.market_snapshots(id uuid,observed_at timestamptz,created_at timestamptz);
    create table public.analysis_versions(id uuid,created_at timestamptz,version integer);
    create table public.official_picks(id uuid,stage_id uuid,created_at timestamptz);
    create table public.pick_results(id uuid,pick_id uuid,result text,created_at timestamptz);
    create table public.pick_entries(id uuid,created_at timestamptz);
    create table public.closing_lines(id uuid,created_at timestamptz);
    create table public.process_reviews(id uuid,created_at timestamptz);
    create table public.bankroll_transactions(id uuid,created_at timestamptz);
    create table public.audit_events(id uuid,created_at timestamptz);
    do $$declare t text; begin
      foreach t in array array['challenges','challenge_stages','market_snapshots','analysis_versions','official_picks','pick_entries','closing_lines','pick_results','process_reviews','bankroll_transactions','audit_events'] loop
        execute format('alter table public.%I enable row level security',t);
        execute format('create policy public_read on public.%I for select to anon,authenticated using(true)',t);
      end loop;
    end $$;
  `);
  for (const name of ["20260930133259_membership_and_payments.sql","20261001124054_subscription_billing.sql","20261003215821_signup_premium_trial.sql"]) {
    const body=source(name); await raw(body); console.log("baseline",name,digest(body));
  }
  // Exact existing checkout-during-erasure guard; unrelated personal tracking/social delete logic not needed.
  const erasure=source("20261014095726_full_account_deletion.sql");
  const e1=erasure.indexOf("create function private.begin_account_erasure");
  const e2=erasure.indexOf("create function private.guard_billing_during_erasure");
  const e3=erasure.indexOf("-- Narrow exception only",e2);
  assert.ok(e1>0 && e2>e1 && e3>e2,"exact source slice markers changed; review instead of fake guard");
  await raw(erasure.slice(0,e1)); await raw(erasure.slice(e2,e3));


 const migrated=source("20261213113000_premium_price_catalog.sql");
 await raw(migrated);console.log("concurrency migration",digest(migrated));
 await raw("commit"); // independent synthetic transactions need visible fixtures
 await a.connect();connected.push(a);await b.connect();connected.push(b);

 const first=U(1),o1=U(101),o2=U(102);await seedUser(first);
 await begin(a);
 const firstOrder=(await a.query(orderSql,[o1,first])).rows[0].v;
 assert.equal(firstOrder.id,o1);
 const retry=await second(orderSql,[o2,first]);
 assert.ok(retry.ok);assert.equal(retry.rows[0].v.id,o1);
 assert.equal((await one("select count(*)::int n from private.billing_orders where user_id=$1",[first])).n,1);

 const delayed=U(2),od=U(103),no=U(104);await seedUser(delayed);await stale(od,delayed,"cs_test_delayed");
 await begin(a);await a.query(syncSql,[invoice(od,"delayed")]);
 const block=await second(orderSql,[no,delayed]);
 assert.equal(block.ok,false);assert.match(block.error.message,/Access or subscription already exists/);
 assert.equal((await one("select count(*)::int n from private.billing_orders where user_id=$1 and state='paid'",[delayed])).n,1);
 assert.equal((await one("select count(*)::int n from private.billing_orders where user_id=$1",[delayed])).n,1);

 const released=U(3),oe=U(105),ne=U(106);await seedUser(released);await stale(oe,released,"cs_test_terminal");
 await begin(a);assert.equal((await a.query(releaseSql,[oe,released,"cs_test_terminal"])).rows[0].v,true);
 const late=await second(syncSql,[invoice(oe,"late_conflict")]);
 assert.equal(late.ok,false);assert.match(late.error.message,/Invalid subscription order/);
 assert.equal((await one("select count(*)::int n from private.billing_subscriptions where user_id=$1",[released])).n,0);
 await begin(a);const next=(await a.query(orderSql,[ne,released])).rows[0].v;await a.query("commit");
 assert.equal(next.id,ne);

 const same=U(4),os=U(107);await seedUser(same);await stale(os,same,"cs_test_same");
 await begin(a);assert.equal((await a.query(releaseSql,[os,same,"cs_test_same"])).rows[0].v,true);
 const duplicateRelease=await second(releaseSql,[os,same,"cs_test_same"]);
 assert.ok(duplicateRelease.ok);assert.equal(duplicateRelease.rows[0].v,false);
 console.log("PASS real PG16 concurrent exact-user allocation, delayed paid webhook, release-vs-late receipt, and idempotent release serialization; synthetic rows only");
}finally{
 // Release any blocked synthetic transaction before ending clients.
 for(const client of [a,b,admin])if(connected.includes(client)){try{await client.query("rollback");}catch{}await client.end();}
}

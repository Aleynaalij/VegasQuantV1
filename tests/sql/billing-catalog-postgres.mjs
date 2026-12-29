// Disposable PG16 only. Exact repository billing migrations; no external API or production data.
import pg from "pg";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const db = new pg.Client({
  host: "127.0.0.1", port: 5432, database: "vq_billing_fixture",
  user: "postgres", password: "vq_fixture_only", ssl: false,
});
const source = name => readFileSync(new URL("../../supabase/migrations/" + name, import.meta.url), "utf8");
const digest = body => createHash("sha256").update(body).digest("hex");
// Stripe invoice line.period.end is Unix seconds; pg returns Date objects.
// Date.parse(Date) stringifies without milliseconds, so use exact Date#getTime.
const stripeEnd = date => new Date(Math.floor(date.getTime()/1000)*1000).toISOString();
const pgInstant = date => {
  assert.ok(date instanceof Date && Number.isFinite(date.getTime()),"invalid PG timestamptz");
  return date.getTime();
};
const U = n => "00000000-0000-4000-8000-" + String(n).padStart(12,"0");
const season = "2027-02-16T12:00:00Z";
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
const raw = sql => db.query(sql);
const permittedRoles = new Set(["anon","authenticated","service_role","postgres"]);
const as = async (role, sql, params = []) => {
  assert.ok(permittedRoles.has(role));
  await raw("set local role " + role);
  const rows = await q(sql, params);
  await raw("reset role");
  return rows;
};
let negativeCount = 0;
const denies = async (role, sql, params, expect) => {
  assert.ok(permittedRoles.has(role));
  await raw("savepoint deny_case");
  let err;
  try {
    await raw("set local role " + role);
    await q(sql, params);
  } catch (error) { err = error; }
  await raw("rollback to savepoint deny_case");
  await raw("reset role");
  await raw("release savepoint deny_case");
  assert.ok(err, "Expected denial: " + sql);
  assert.match(err.message, expect);
  negativeCount++;
};
const service = (sql, params=[]) => as("service_role",sql,params);
const order2 = async (order,user,plan,expiry,amount) =>
  (await service("select public.billing_order_v2($1,$2,$3,$4,$5) o",[order,user,plan,expiry,amount]))[0].o;
const orderOld = async (order,user,plan,expiry) =>
  (await service("select public.billing_order($1,$2,$3,$4) o",[order,user,plan,expiry]))[0].o;
const quote = async () => (await service("select public.billing_catalog_v2() q"))[0].q;
const invoice = (order,id,amount,period,event,extra={}) => ({
  order_id:order, id:"sub_"+order, customer_id:"cus_"+order, status:"active",
  cancel_at_period_end:false, invoice_id:id, amount_paid:amount, payment_intent:"pi_"+id,
  period_end:period, event_id:event, event_type:"invoice.paid", ...extra
});
const sync = p => service("select public.billing_subscription_sync($1::jsonb)",[JSON.stringify(p)]);
const has = async user => {
  await q("select set_config('request.jwt.claim.sub',$1,true)",[user]);
  const [r] = await as("authenticated","select private.has_membership() allowed");
  return r.allowed;
};
let began=false;
try {
  await db.connect();
  const guard=await one("select current_database() db,current_user usr,current_setting('server_version_num')::int version,to_regnamespace('private') as p,to_regnamespace('auth') as a");
  assert.equal(guard.db,"vq_billing_fixture"); assert.equal(guard.usr,"postgres");
  assert.equal(Math.floor(guard.version/10000),16,"requires PG16, not an embedded compatibility shim");
  assert.equal(guard.p,null); assert.equal(guard.a,null,"must be a fresh disposable database");
  await raw("begin"); began=true;
  await raw("set local statement_timeout='15s'; set local lock_timeout='5s'; set local timezone='UTC'");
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

  const [legacy,existingPass,oldPending,newMember,oldFullPending,unconfirmed,erasing,trial,historical10,historical7,preV2,postDeclined,retired] = Array.from({length:13},(_,i)=>U(i+1));
  for(const user of [legacy,existingPass,oldPending,newMember,oldFullPending,unconfirmed,erasing,trial,historical10,historical7,preV2,postDeclined,retired])
    await q("insert into auth.users(id,email_confirmed_at,created_at) values($1,case when $2 then null else now() end,case when $3 then now()-interval '1 day' else now()-interval '60 days' end)",[user,user===unconfirmed,user===trial]);
  await q("insert into private.account_erasure_jobs(user_id) values($1)",[erasing]);
  const clock=await one("select now() as now,now()+interval '30 days' as plus30,now()+interval '60 days' as plus60,now()+interval '90 days' as plus90,now()+interval '120 days' as plus120,now()<$1::timestamptz season_open",[season]);
  const expiry=clock.plus30.toISOString(), firstPeriod=stripeEnd(clock.plus30),
    date60=stripeEnd(clock.plus60), date90=stripeEnd(clock.plus90), date120=stripeEnd(clock.plus120);
  const currentSecond=stripeEnd(clock.now);
  const nextSecond=new Date(Date.parse(currentSecond)+1000).toISOString();
  assert.ok(Date.parse(currentSecond)<=pgInstant(clock.now) && Date.parse(nextSecond)>pgInstant(clock.now));
  const O5=U(101), O20=U(102), Opend=U(103), O9=U(104), Oseason=U(105), O10=U(109), O7=U(110), Opv=U(111);
  assert.equal((await orderOld(O5,legacy,"monthly",expiry)).amount,500);
  await sync(invoice(O5,"in_old",500,firstPeriod,"evt_old"));
  assert.equal((await orderOld(Opend,oldPending,"monthly",expiry)).amount,500);
  if(clock.season_open) {
    assert.equal((await orderOld(Oseason,oldFullPending,"full",season)).amount,2000);
    await service("select public.billing_link($1,$2)",[Oseason,"cs_pending_season"]);
  }
  // Existing paid one-time passes and historical old prices, seeded as real baseline DDL permits.
  for(const [id,user,plan,amount,end] of [[O20,existingPass,"full",2000,season],[O10,historical10,"full",1000,"2026-12-01T12:00:00Z"],[O7,historical7,"half",700,"2026-12-01T12:00:00Z"]]) {
    await q("insert into private.billing_orders(id,user_id,plan,amount,expires_at,state,created_at) values($1,$2,$3,$4,$5,'paid','2026-10-02')",[id,user,plan,amount,end]);
    await q("insert into private.memberships(user_id,season,plan,starts_at,expires_at,order_id) values($1,'2026',$2,'2026-10-02',$3,$4)",[user,plan,end,id]);
  }
  const ordersBefore=await q("select to_jsonb(o) as payload from private.billing_orders o order by id");
  const membershipsBefore=await q("select to_jsonb(m) as payload from private.memberships m order by id");
  const subsBefore=await q("select to_jsonb(s) as payload from private.billing_subscriptions s order by id");
  assert.equal(await has(trial),true);
  assert.equal((await one("select count(*)::int n from private.billing_orders where user_id=$1",[trial])).n,0);
  assert.equal(await has(legacy),true);

  // These are the actual old named constraints and guard from repository migrations.
  // Fail if a prerequisite was not installed; do not synthesize a missing billing function/table.
  const baselineCheck=await one("select pg_get_constraintdef(oid) definition from pg_constraint where conrelid='private.billing_orders'::regclass and conname='billing_orders_amount_check'");
  assert.ok(baselineCheck && [500,700,1000,2000].every(amount=>baselineCheck.definition.includes(String(amount))) && !baselineCheck.definition.includes("999"));
  assert.equal((await one("select count(*)::int n from pg_trigger where tgrelid='private.billing_orders'::regclass and tgname='billing_erasure_guard' and not tgisinternal")).n,1);
  assert.equal((await one("select to_regprocedure('private.billing_order(uuid,uuid,text,timestamptz)') is not null old_order,to_regprocedure('private.billing_subscription_sync(jsonb)') is not null old_sync")).old_order,true);
  assert.equal((await one("select to_regprocedure('private.billing_subscription_sync(jsonb)') is not null old_sync")).old_sync,true);

  const migrated=source("20261213113000_premium_price_catalog.sql");
  await raw(migrated); console.log("candidate migration",digest(migrated),"PG",guard.version);
  assert.deepEqual(await q("select to_jsonb(o) as payload from private.billing_orders o order by id"),ordersBefore);
  assert.deepEqual(await q("select to_jsonb(m) as payload from private.memberships m order by id"),membershipsBefore);
  assert.deepEqual(await q("select to_jsonb(s) as payload from private.billing_subscriptions s order by id"),subsBefore);
  assert.equal(await has(trial),true); assert.equal(await has(legacy),true);
  assert.equal(await has(existingPass),clock.season_open);

  const policy=await one("select singleton,premium_999_active,sales_paused from private.billing_catalog_policy");
  assert.deepEqual(policy,{singleton:true,premium_999_active:false,sales_paused:false});
  assert.equal((await one("select relrowsecurity from pg_class where oid='private.billing_catalog_policy'::regclass")).relrowsecurity,true);
  const expectAcl = await q("select rolname,has_function_privilege(rolname,'public.billing_catalog_v2()','EXECUTE') catalog,has_function_privilege(rolname,'public.billing_order_v2(uuid,uuid,text,timestamptz,integer)','EXECUTE') orders,has_function_privilege(rolname,'public.billing_monthly_order_amount(uuid)','EXECUTE') amount,has_table_privilege(rolname,'private.billing_catalog_policy','SELECT') policy,has_table_privilege(rolname,'private.billing_catalog_policy','UPDATE') policy_edit,has_function_privilege(rolname,'private.billing_order_with_quote(uuid,uuid,text,timestamptz,integer,boolean)','EXECUTE') helper,has_function_privilege(rolname,'private.billing_catalog_prices(boolean)','EXECUTE') prices from pg_roles where rolname in ('anon','authenticated','service_role') order by rolname");
  assert.deepEqual(expectAcl,["anon","authenticated","service_role"].map(rolname=>({rolname,catalog:rolname==="service_role",orders:rolname==="service_role",amount:rolname==="service_role",policy:false,policy_edit:false,helper:false,prices:false})));
  assert.deepEqual(await q("select n.nspname as namespace,p.prosecdef as definer from pg_proc p join pg_namespace n on n.oid=p.pronamespace where proname='billing_order_v2' order by n.nspname"),[{namespace:"private",definer:true},{namespace:"public",definer:false}]);
  for(const r of ["anon","authenticated"]) {
    await denies(r,"select public.billing_catalog_v2()",[],/permission denied/);
    await denies(r,"select public.billing_order_v2($1,$2,$3,$4,$5)",[U(900),newMember,"monthly",expiry,500],/permission denied/);
    await denies(r,"select public.billing_monthly_order_amount($1)",[O5],/permission denied/);
  }
  await denies("service_role","select * from private.billing_catalog_policy",[],/permission denied/);
  await denies("service_role","update private.billing_catalog_policy set premium_999_active=true",[],/permission denied/);

  const old=await quote();
  assert.deepEqual(old.map(o=>[o.plan,o.amount,o.recurring]),clock.season_open?[["full",2000,false],["monthly",500,true]]:[["monthly",500,true]]);
  if(clock.season_open) assert.equal(Date.parse(old[0].expires_at),Date.parse(season));
  assert.equal(old.find(o=>o.plan==="monthly").expires_at,null);
  const pricingSql="select public.billing_order_v2($1,$2,$3,$4,$5)";
  await denies("service_role",pricingSql,[U(901),postDeclined,"monthly",expiry,999],/Pricing changed/);
  assert.equal((await order2(Opv,preV2,"monthly",expiry,500)).amount,500);
  assert.equal((await order2(U(902),preV2,"monthly",expiry,500)).id,Opv);
  assert.equal((await one("select count(*)::int n from private.billing_orders where user_id=$1",[preV2])).n,1);
  await denies("service_role",pricingSql,[U(903),unconfirmed,"monthly",expiry,500],/Confirmed account required/);
  if(clock.season_open) await denies("service_role",pricingSql,[U(904),existingPass,"full",season,2000],/Access or subscription already exists/);

  // Activation is deliberately only a fixture owner transaction, never the production setting.
  assert.equal((await db.query("update private.billing_catalog_policy set premium_999_active=true where singleton and not sales_paused")).rowCount,1);
  assert.deepEqual(await quote(),[{plan:"monthly",amount:999,recurring:true,expires_at:null}]);
  await denies("service_role","select public.billing_order($1,$2,$3,$4)",[U(910),postDeclined,"monthly",expiry],/Pricing changed/);
  await denies("service_role",pricingSql,[U(911),postDeclined,"monthly",expiry,500],/Pricing changed/);
  await denies("service_role",pricingSql,[U(912),retired,"full",season,2000],/Pricing changed/);
  await denies("service_role",pricingSql,[U(913),postDeclined,"monthly",expiry,null],/Pricing changed/);
  await denies("service_role",pricingSql,[U(914),postDeclined,"monthly",clock.now,999],/Invalid plan/);
  await denies("service_role",pricingSql,[U(915),legacy,"monthly",expiry,999],/Access or subscription already exists/);
  await denies("service_role",pricingSql,[U(916),oldPending,"monthly",expiry,999],/Another checkout is pending/);
  await denies("service_role",pricingSql,[U(917),erasing,"monthly",expiry,999],/Account deletion is in progress/);
  await denies("postgres","insert into private.billing_orders(id,user_id,plan,amount,expires_at) values($1,$2,'full',999,$3)",[U(918),postDeclined,expiry],/billing_orders_amount_check/);
  const newOrder=await order2(O9,newMember,"monthly",expiry,999);
  assert.equal(newOrder.amount,999); assert.equal(newOrder.id,O9);
  assert.equal((await order2(U(919),newMember,"monthly",expiry,999)).id,O9);
  for(const [id,amount] of [[O5,500],[Opend,500],[O9,999],[O20,null],[U(999),null]])
    assert.equal((await service("select public.billing_monthly_order_amount($1) a",[id]))[0].a,amount);

  // Existing pending $5 and $20 orders may fulfill at original terms after activation.
  await service("select public.billing_link($1,$2)",[Opend,"cs_pending_monthly"]);
  await sync(invoice(Opend,"in_pending",500,firstPeriod,"evt_pending"));
  if(clock.season_open) {
    await service("select public.billing_fulfill($1,$2,$3,$4,$5,$6)",[Oseason,"cs_pending_season","pi_season",2000,"evt_season","checkout.session.completed"]);
    assert.equal(pgInstant((await one("select expires_at from private.memberships where order_id=$1",[Oseason])).expires_at),Date.parse(season));
  }

  // The actual entitlement predicate is strict paid_until > now(), not >=. The same
  // original $9.99 order may record a historical invoice without granting access.
  await sync(invoice(O9,"in_new_expired_boundary",999,currentSecond,"evt_new_expired_boundary"));
  assert.equal(pgInstant((await one("select paid_until from private.billing_subscriptions where order_id=$1",[O9])).paid_until),Date.parse(currentSecond));
  assert.equal(await has(newMember),false,"a period at/before the current second is expired");
  await sync(invoice(O9,"in_new_future_boundary",999,nextSecond,"evt_new_future_boundary"));
  assert.equal(pgInstant((await one("select paid_until from private.billing_subscriptions where order_id=$1",[O9])).paid_until),Date.parse(nextSecond));
  assert.equal(await has(newMember),true,"the next Stripe epoch second qualifies");
  
  // Renewal prices are bound to original order, not the current offer; invoice replay is idempotent.
  const oldRenew=invoice(O5,"in_old_renew",500,date60,"evt_old_renew");
  const newPay=invoice(O9,"in_new",999,date60,"evt_new");
  await sync(oldRenew); await sync(oldRenew); await sync(newPay); await sync(newPay);
  assert.equal((await one("select count(*)::int n from private.billing_invoices where id='in_old_renew' or id='in_new'")).n,2);
  assert.equal((await one("select count(*)::int n from private.billing_events where event_id='evt_old_renew' or event_id='evt_new'")).n,2);
  await denies("service_role","select public.billing_subscription_sync($1::jsonb)",[JSON.stringify(invoice(O5,"in_bad_old",999,date90,"evt_bad_old"))],/Invoice mismatch/);
  await denies("service_role","select public.billing_subscription_sync($1::jsonb)",[JSON.stringify(invoice(O9,"in_bad_new",500,date90,"evt_bad_new"))],/Invoice mismatch/);
  assert.equal((await one("select count(*)::int n from private.billing_invoices where id like 'in_bad_%'")).n,0);
  assert.equal(pgInstant((await one("select paid_until from private.billing_subscriptions where order_id=$1",[O5])).paid_until),Date.parse(date60));
  assert.equal(pgInstant((await one("select paid_until from private.billing_subscriptions where order_id=$1",[O9])).paid_until),Date.parse(date60));
  assert.equal(await has(newMember),true);
  await sync(invoice(O9,null,999,date60,"evt_cancel",{status:"canceled",cancel_at_period_end:true,event_type:"customer.subscription.deleted"}));
  assert.deepEqual(await one("select status,cancel_at_period_end,paid_until from private.billing_subscriptions where order_id=$1",[O9]),{status:"canceled",cancel_at_period_end:true,paid_until:new Date(date60)});
  assert.equal(await has(newMember),true,"paid-through access survives cancellation");

  // Refund/dispute blocking persists even if an older signed paid event later arrives.
  await service("select public.billing_revoke($1,$2,$3)",["pi_in_new","evt_refund","charge.refunded"]);
  assert.equal(await has(newMember),false);
  await sync(invoice(O9,"in_late_new",999,date90,"evt_late_new"));
  assert.equal((await one("select blocked from private.billing_subscriptions where order_id=$1",[O9])).blocked,true);
  assert.equal(await has(newMember),false);

  // Pause prevents future sales but original-price renewal remains valid.
  await raw("update private.billing_catalog_policy set sales_paused=true where singleton");
  assert.deepEqual(await quote(),[]);
  await denies("service_role","select public.billing_order($1,$2,$3,$4)",[U(920),postDeclined,"monthly",expiry],/Pricing changed/);
  await denies("service_role",pricingSql,[U(921),postDeclined,"monthly",expiry,999],/Pricing changed/);
  await sync(invoice(O5,"in_paused_renewal",500,date120,"evt_paused_renewal"));
  assert.equal(pgInstant((await one("select paid_until from private.billing_subscriptions where order_id=$1",[O5])).paid_until),Date.parse(date120));
  assert.equal(await has(legacy),true);
  assert.equal((await one("select count(*)::int n from private.billing_orders where amount=999")).n,1);
  assert.ok((await one("select count(*)::int n from private.billing_orders where id in ($1,$2) and amount in (700,1000)",[O7,O10])).n===2);
  console.log("PASS synthetic PG16 catalog migration; denied",negativeCount,"invalid/unauthorized operations; no Stripe or production");
} finally {
  if(began) await raw("rollback");
  await db.end();
}

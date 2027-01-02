// Manual, isolated acceptance only. Never triggered by ordinary CI or PRs.
// Actual checkout/portal handlers + Stripe test account + real PG16 billing RPC.
import pg from "pg";
import Stripe from "stripe";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash, randomUUID} from "node:crypto";
import {createServer} from "node:http";
const EXPECTED_ACCOUNT="acct_1ULCigB6XHJ0LCNq";
const EXPECTED_PRICE="price_1UryFtB6XHJ0LCNqEGx5YqmR";
const EXPECTED_PRODUCT="prod_VtlnAEthCSvipV";
const key=process.env.VQ_STRIPE_SANDBOX_RESTRICTED_KEY;
if(process.env.VQ_RUN_STRIPE_SANDBOX!=="true" || !key?.startsWith("rk_test_")) throw Error("Explicit test-only restricted sandbox run required");
const realFetch=globalThis.fetch;
const requireForwarding=process.env.VQ_REQUIRE_STRIPE_FORWARDING==="true";
const forwardedSecret=process.env.VQ_STRIPE_CLI_FORWARDING_SECRET;
if(requireForwarding&&!forwardedSecret?.startsWith("whsec_")) throw Error("Explicit protected CLI signing secret required");
const app="http://127.0.0.1:3100", localDb="http://127.0.0.1:54321";
const db=new pg.Client({host:"127.0.0.1",port:5432,database:"vq_billing_fixture",user:"postgres",password:"vq_fixture_only",ssl:false});
const source=name=>readFileSync(new URL("../../supabase/migrations/"+name,import.meta.url),"utf8");
const digest=body=>createHash("sha256").update(body).digest("hex");
const q=async(sql,params=[]) => (await db.query(sql,params)).rows;
const one=async(sql,params=[]) => (await q(sql,params))[0];
const raw=sql=>db.query(sql);
const stripe=new Stripe(key,{maxNetworkRetries:0});
const user=randomUUID(),other=randomUUID(),token=randomUUID(),otherToken=randomUUID();
const email="vq-sandbox-"+user+"@example.com";
let verified=false, confirmed=true, ageVerified=false, phase="account proof", sessionId=null, subId=null, connected=false;
const roles=new Set(["service_role","authenticated"]);
const serviceToken="vq-disposable-fixture-service";
const webhookSecret=requireForwarding?forwardedSecret:"whsec_"+randomUUID().replaceAll("-","");
let forwardServer=null, forwardedEventId=null;
const hit=[];
async function as(role,sql,params=[],uid=user){
 assert.ok(roles.has(role));
 await raw("begin");
 try{
   await q("select set_config('request.jwt.claim.sub',$1,true)",[uid]);
   await raw("set local role "+role);
   const rows=await q(sql,params);await raw("commit");return rows;
 }catch(e){await raw("rollback");throw e;}
}
const service=async(sql,params=[])=> (await as("service_role",sql,params))[0]?.v;
const membership=async(uid=user)=> (await as("authenticated","select public.membership_status() v",[],uid))[0]?.v;
const request=(path,body,auth=token)=>new Request(app+path,{method:body===undefined?"GET":"POST",headers:{origin:app,authorization:"Bearer "+auth,"content-type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});
function idOf(x){return typeof x==="string"?x:x?.id}
// Optional genuine provider delivery through an independently authenticated,
// test-only Stripe CLI. Raw signature and exact event identity are checked.
// No event or signature is logged; listener is loopback-only and bounded.
async function startForwarder(webhook,order){
 const server=createServer(async(req,res)=>{
  let status=400;
  try{
   if(req.method!=="POST"||req.url!=="/api/stripe/webhook"){
    res.writeHead(404).end();return;
   }
   const chunks=[];let length=0;
   for await(const chunk of req){
    length+=chunk.length;
    if(length>1024*1024){res.writeHead(413).end();return;}
    chunks.push(chunk);
   }
   const payload=Buffer.concat(chunks).toString("utf8"),sig=req.headers["stripe-signature"];
   if(typeof sig!=="string")throw Error("Missing signature");
   const event=stripe.webhooks.constructEvent(payload,sig,webhookSecret);
   const object=event.data.object;
   if(event.livemode!==false)throw Error("Non-sandbox event");
   if(event.type!=="checkout.session.completed"||object.id!==sessionId){
    res.writeHead(202).end();return;
   }
   assert.equal(object.client_reference_id,user);
   assert.equal(object.metadata?.order_id,order.id);
   assert.equal(object.metadata?.user_id,user);
   const ack=await webhook.POST(new Request(app+"/api/stripe/webhook",{
    method:"POST",body:payload,headers:{"stripe-signature":sig},
   }));
   assert.equal(ack.status,200);assert.equal((await ack.json()).test_only,true);
   forwardedEventId=event.id;status=200;
  }catch{/* never emit raw body, signature, or provider errors */}
  res.writeHead(status).end();
 });
 server.requestTimeout=15_000;
 await new Promise((resolve,reject)=>{
  server.once("error",reject);server.listen(4242,"127.0.0.1",resolve);
 });
 return server;
}
try{
 // No write until account and known sandbox price are independently verified.
 const account=await realFetch("https://api.stripe.com/v1/account",{headers:{Authorization:"Bearer "+key},redirect:"error"});
 assert.ok(account.ok); assert.equal((await account.json()).id,EXPECTED_ACCOUNT);
 const price=await stripe.prices.retrieve(EXPECTED_PRICE);
 assert.equal(price.livemode,false);assert.equal(idOf(price.product),EXPECTED_PRODUCT);
 assert.equal(price.currency,"usd");assert.equal(price.unit_amount,999);assert.equal(price.recurring?.interval,"month");
 const product=await stripe.products.retrieve(EXPECTED_PRODUCT);assert.equal(product.livemode,false);
 verified=true;
 phase="fresh disposable PG16";
 await db.connect();connected=true;
 const guard=await one("select current_database() db,current_user usr,current_setting('server_version_num')::int version,to_regnamespace('private') as p,to_regnamespace('auth') as a");
 assert.equal(guard.db,"vq_billing_fixture"); assert.equal(guard.usr,"postgres");
 assert.equal(Math.floor(guard.version/10000),16);
 assert.equal(guard.p,null);assert.equal(guard.a,null);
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
    const body=source(name); await raw(body); console.log("baseline migration hash",name,digest(body));
  }
  // Exact existing checkout-during-erasure guard; unrelated personal tracking/social delete logic not needed.
  const erasure=source("20261014095726_full_account_deletion.sql");
  const e1=erasure.indexOf("create function private.begin_account_erasure");
  const e2=erasure.indexOf("create function private.guard_billing_during_erasure");
  const e3=erasure.indexOf("-- Narrow exception only",e2);
  assert.ok(e1>0 && e2>e1 && e3>e2,"exact source slice markers changed; review instead of fake guard");
  await raw(erasure.slice(0,e1)); await raw(erasure.slice(e2,e3));

 const migrated=source("20261213113000_premium_price_catalog.sql");await raw(migrated);console.log("candidate migration hash",digest(migrated));
 for(const id of [user,other])await q("insert into auth.users(id,email_confirmed_at,created_at) values($1,now(),now())",[id]);
 await raw("commit"); // local isolated service only; each actual billing RPC starts a fresh transaction.
 assert.equal((await membership()).trial_active,true);
 assert.equal((await one("select count(*)::int n from private.billing_orders")).n,0);
 const pre=await service("select public.billing_catalog_v2() v");
 assert.ok(pre.some(x=>x.plan==="monthly"&&x.amount===500));
 await q("update private.billing_catalog_policy set premium_999_active=true"); // inspected fixture singleton only
 Object.assign(process.env,{BILLING_ENABLED:"true",STRIPE_MODE:"test",STRIPE_SECRET_KEY:key,
   STRIPE_WEBHOOK_SECRET:webhookSecret,SUPABASE_SERVICE_ROLE_KEY:serviceToken,APP_URL:app,
   NEXT_PUBLIC_SUPABASE_URL:localDb,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"sb_publishable_vq_disposable_fixture",
   STRIPE_SANDBOX_ACCOUNT_ID:EXPECTED_ACCOUNT,VQ_STRIPE_SANDBOX_ACCEPTANCE:"true",STRIPE_LIVE_APPROVED:"false",VQ_COMBINED_STAGE_BUILD:"0"});
 // Only local Supabase client requests are adapted to actual PG statements.
 // This tests the real route, SQL and Stripe provider; not real GoTrue signup or actual age identity.
 globalThis.fetch=async(input,init)=>{
  const req=input instanceof Request? input:new Request(String(input),init), u=new URL(req.url);
  if(u.origin==="https://api.stripe.com"&&u.pathname==="/v1/account"&&req.method==="GET")return realFetch(input,init);
  if(u.origin!==localDb)throw Error("Unexpected HTTP destination");
  const auth=req.headers.get("authorization");
  const uid=auth==="Bearer "+token?user:auth==="Bearer "+otherToken?other:null;
  if(u.pathname==="/auth/v1/user"){
    return uid?Response.json({id:uid,email:uid===user?email:"vq-other-"+other+"@example.com",email_confirmed_at:confirmed?"2026-12-29T00:00:00Z":null,app_metadata:{},user_metadata:{},aud:"authenticated"}):Response.json({message:"Unauthorized"},{status:401});
  }
  const path=u.pathname.split("/").at(-1);hit.push(path);
  if(path==="age_verification_status"&&uid)return Response.json({required:true,verified:ageVerified});
  if(path==="membership_status"&&uid)return Response.json(await membership(uid));
  if(auth!=="Bearer "+serviceToken)return Response.json({message:"Denied"},{status:403});
  const p=await req.json().catch(()=>({}));let data;
  switch(path){
   case "billing_catalog_v2":data=await service("select public.billing_catalog_v2() v");break;
   case "billing_order_v2":data=await service("select public.billing_order_v2($1,$2,$3,$4,$5) v",[p.p_id,p.p_user,p.p_plan,p.p_expires,p.p_expected_amount]);break;
   case "billing_checkout_claim_v2":data=await service("select public.billing_checkout_claim_v2($1,$2) v",[p.p_order,p.p_user]);break;
   case "billing_checkout_link_v2":data=await service("select public.billing_checkout_link_v2($1,$2,$3) v",[p.p_order,p.p_user,p.p_checkout]);break;
   case "billing_checkout_release_expired_v2":data=await service("select public.billing_checkout_release_expired_v2($1,$2,$3,$4) v",[p.p_order,p.p_user,p.p_expected_checkout,p.p_verified_checkout]);break;
   case "billing_account":data=await service("select public.billing_account($1) v",[p.p_user]);break;
   default:throw Error("Unapproved local RPC");
  }
  return Response.json(data);
 };
 const checkout=await import("../../src/app/api/checkout/route.ts");
 const quoteRoute=await import("../../src/app/api/billing/quote/route.ts");
 const portal=await import("../../src/app/api/billing/account/route.ts");
 const webhook=await import("../../src/app/api/stripe/webhook/route.ts");
 const {syncSubscription}=await import("../../src/lib/subscription-sync.ts");
 const {findMembershipPortal}=await import("../../src/lib/billing-portal.ts");
 phase="actual exact sandbox portal policy preflight (before payment)";
 const existingPortal=await findMembershipPortal(stripe.billingPortal.configurations,"test");
 assert.ok(existingPortal||process.env.VQ_SANDBOX_PORTAL_CONFIG_WRITE==="true","sandbox portal configuration creation requires separate approval");
 phase="actual route preflight and auth denial";
 const offer=await (await quoteRoute.GET()).json();assert.equal(offer.mode,"test");assert.equal(offer.enabled,true);
 assert.deepEqual(offer.quotes.map(x=>[x.plan,x.amount]),[["monthly",999]]);
 confirmed=false;assert.equal((await checkout.POST(request("/api/checkout",{plan:"monthly",amount:999}))).status,401);confirmed=true;
 assert.equal((await checkout.POST(request("/api/checkout",{plan:"monthly",amount:999}))).status,403);
 ageVerified=true;assert.equal((await checkout.POST(request("/api/checkout",{plan:"monthly",amount:999}))).status,409);
 assert.equal((await one("select count(*)::int n from private.billing_orders")).n,0);
 await q("update auth.users set created_at=now()-interval '15 days' where id=$1",[user]);
 assert.equal((await membership()).allowed,false);
 for(const body of [{plan:"monthly",amount:500},{plan:"full",amount:2000}])assert.equal((await checkout.POST(request("/api/checkout",body))).status,409);
 assert.equal((await one("select count(*)::int n from private.billing_orders")).n,0);
 phase="actual checkout creation (30-minute provider minimum must pass)";
 const created=await checkout.POST(request("/api/checkout",{plan:"monthly",amount:999}));assert.equal(created.status,200);
 const url=(await created.json()).url;
 const order=await one("select id,amount,checkout_id,created_at,checkout_session_expires_at from private.billing_orders where user_id=$1",[user]);
 assert.equal(order.amount,999);sessionId=order.checkout_id;assert.match(sessionId,/^cs_test_/);
 const session=await stripe.checkout.sessions.retrieve(sessionId,{expand:["line_items"]});
 assert.equal(session.livemode,false);assert.equal(session.mode,"subscription");assert.equal(session.currency,"usd");
 assert.equal(session.amount_total,999);assert.equal(session.metadata.order_id,order.id);assert.equal(session.client_reference_id,user);
 assert.equal(session.line_items.data[0].price.recurring.interval,"month");
 assert.equal(Number(order.checkout_session_expires_at),Math.floor(order.created_at.getTime()/1000)+1860);
 assert.equal(session.expires_at,Number(order.checkout_session_expires_at));
 assert.ok(session.expires_at-session.created>=1800,"actual Stripe session satisfies documented minimum");
 assert.equal(new URL(url).origin,"https://checkout.stripe.com");
 const retry=await checkout.POST(request("/api/checkout",{plan:"monthly",amount:999}));assert.equal(retry.status,200);assert.equal((await retry.json()).url,url);
 assert.equal((await one("select count(*)::int n from private.billing_orders where user_id=$1",[user])).n,1);
 phase="Stripe hosted test checkout";
 if(process.env.VQ_SANDBOX_BROWSER!=="true")throw Error("Verified test checkout session; actual payment not completed");
 if(requireForwarding)forwardServer=await startForwarder(webhook,order);
 const {chromium}=await import("playwright");const browser=await chromium.launch({headless:true});
 try{
   const page=await browser.newPage();
   await page.goto(url,{waitUntil:"domcontentloaded"});
   // Synthetic test card only, exact verified cs_test_ session. No screenshots/traces/logs.
   await page.getByLabel(/card number/i).fill("4242424242424242");
   await page.getByLabel(/expiration/i).fill("12/34");
   await page.getByLabel(/security code|cvc/i).fill("123");
   const name=page.getByLabel(/cardholder name|name on card/i);if(await name.count())await name.fill("VQ Sandbox");
   const zip=page.getByLabel(/zip|postal code/i);if(await zip.count())await zip.fill("20001");
   await page.getByRole("button",{name:/subscribe|pay/i}).click();
   // Redirect may be loopback; entitlement is based on provider state not landing page.
   for(let i=0;i<30;i++){const s=await stripe.checkout.sessions.retrieve(sessionId);if(s.payment_status==="paid"){subId=idOf(s.subscription);break;}await new Promise(r=>setTimeout(r,2000));}
 } finally {await browser.close();}
 assert.ok(subId);
 phase="completed payment awaiting webhook must not reopen checkout within reservation";
 // The normal test webhook can acknowledge without fulfillment, so the local
 // fixture still has no access. An exact completed linked provider session must
 // be held, not returned or recreated, before subscription sync.
 assert.equal((await membership()).allowed,false);
 const pendingComplete=await checkout.POST(request("/api/checkout",{plan:"monthly",amount:999}));
 assert.equal(pendingComplete.status,409);
 assert.equal((await one("select count(*)::int n from private.billing_orders where user_id=$1",[user])).n,1);
 phase="actual provider event and same fulfillment handler on PG16";
 const events=await stripe.events.list({type:"checkout.session.completed",limit:50,created:{gte:Math.floor(order.created_at.getTime()/1000)}});
 const ev=events.data.find(x=>x.data.object.id===sessionId);
 assert.ok(ev);const event=await stripe.events.retrieve(ev.id);assert.equal(event.livemode,false);
 if(requireForwarding){
   phase="genuine Stripe CLI forwarded exact event";
   for(let i=0;i<30&&!forwardedEventId;i++)await new Promise(r=>setTimeout(r,1000));
   assert.equal(forwardedEventId,event.id,"actual forwarded event must match freshly retrieved provider record");
   assert.equal((await membership()).allowed,false,"signed test delivery never unlocks access");
   console.log("PASS exact provider event received via CLI signature, actual webhook route acknowledged test_only");
 }
 // Locally generated signature tests actual normal route's no-fulfillment invariant,
 // NOT genuine Stripe webhook delivery. Separate CLI-forwarded signed event still required.
 const payload=JSON.stringify(event), sig=stripe.webhooks.generateTestHeaderString({payload,secret:webhookSecret});
 const invalid=await webhook.POST(new Request(app+"/api/stripe/webhook",{method:"POST",body:payload,headers:{"stripe-signature":"invalid"}}));assert.equal(invalid.status,400);
 const wr=await webhook.POST(new Request(app+"/api/stripe/webhook",{method:"POST",body:payload,headers:{"stripe-signature":sig}}));
 assert.equal(wr.status,200);assert.equal((await wr.json()).test_only,true);assert.equal((await membership()).allowed,false);
 const syncDb={rpc:async(name,p)=>{
   const calls={
    billing_monthly_order_amount:["select public.billing_monthly_order_amount($1) v",[p.p_order]],
    billing_subscription_sync:["select public.billing_subscription_sync($1::jsonb) v",[JSON.stringify(p.p)]],
    billing_subscription_block:["select public.billing_subscription_block($1,$2,$3) v",[p.p_id,p.p_event,p.p_type]],
   };
   if(!calls[name])throw Error("Unapproved isolated fulfillment RPC");
   return {data:await service(...calls[name]),error:null};
 }};
 await syncSubscription(stripe,subId,event,syncDb);
 assert.equal((await membership()).allowed,true);
 await syncSubscription(stripe,subId,event,syncDb);
 assert.equal((await membership(other)).trial_active,true); // no cross-account writes
 assert.equal((await one("select count(*)::int n from private.billing_subscriptions where user_id=$1",[other])).n,0);
 phase="actual account portal and test subscription period-end cancellation";
 const status=await (await portal.GET(request("/api/billing/account"))).json();assert.ok(status.subscription.paid_until);
 assert.equal((await portal.POST(request("/api/billing/account",{},otherToken))).status,404);
 const beforeCancel=await stripe.subscriptions.retrieve(subId);
 assert.equal(beforeCancel.livemode,false);assert.equal(beforeCancel.metadata.user_id,user);
 assert.equal(beforeCancel.cancel_at_period_end,false);
 const customerId=idOf(beforeCancel.customer);
 const scopedSub=await stripe.subscriptions.list({customer:customerId,status:"all",limit:100});
 assert.equal(scopedSub.has_more,false);assert.equal(scopedSub.data.length,1);
 assert.equal(scopedSub.data[0].id,subId);
 const originalPeriods=beforeCancel.items.data.map(x=>x.current_period_end);
 assert.ok(originalPeriods.length===1&&Number.isSafeInteger(originalPeriods[0]));
 const portalResponse=await portal.POST(request("/api/billing/account",{}));assert.equal(portalResponse.status,200);
 const portalUrl=(await portalResponse.json()).url;assert.equal(new URL(portalUrl).origin,"https://billing.stripe.com");
 const confirmedPortal=await findMembershipPortal(stripe.billingPortal.configurations,"test");
 assert.ok(confirmedPortal);
 if(existingPortal)assert.equal(confirmedPortal.id,existingPortal.id);
 // Test through the hosted UI, never substitute subscriptions.update(). The
 // verified synthetic customer has exactly one subscription; stop on ambiguity,
 // unexpected navigation, verification challenge, or changed provider UI.
 const portalBrowser=await chromium.launch({headless:true});
 try{
   const page=await portalBrowser.newPage();
   const portalOrigin=()=>assert.equal(new URL(page.url()).origin,"https://billing.stripe.com");
   const cancelAction=page.getByRole("button",{name:/^cancel (subscription|plan)$/i}).or(page.getByRole("link",{name:/^cancel (subscription|plan)$/i}));
   await page.goto(portalUrl,{waitUntil:"domcontentloaded"});
   portalOrigin();
   await page.getByText("Vegas Quant — Monthly Access",{exact:true}).first().waitFor({state:"visible"});
   await cancelAction.waitFor({state:"visible"});
   assert.equal(await cancelAction.count(),1);portalOrigin();await cancelAction.click();
   // Some hosted variants schedule cancellation on the first confirmation.
   // Only click a second button after the explicit cancellation confirmation screen.
   const alreadyScheduled=(await stripe.subscriptions.retrieve(subId)).cancel_at_period_end===true;
   if(!alreadyScheduled){
     const confirmAction=page.getByRole("button",{name:/^(confirm cancellation|cancel subscription|cancel plan)$/i});
     await page.getByText(/(subscription|plan) (will end|will be canceled)|access until|keep your access until/i).first().waitFor({state:"visible"});
     await confirmAction.waitFor({state:"visible"});
     assert.equal(await confirmAction.count(),1);portalOrigin();await confirmAction.click();
   }
   // Poll actual provider state, not UI copy. No API cancellation fallback.
   for(let i=0;i<30;i++){
     const current=await stripe.subscriptions.retrieve(subId);
     if(current.cancel_at_period_end===true) break;
     await new Promise(r=>setTimeout(r,1000));
   }
 } finally {await portalBrowser.close();}
 const canceled=await stripe.subscriptions.retrieve(subId);
 assert.equal(canceled.livemode,false);assert.equal(canceled.cancel_at_period_end,true);
 assert.equal(canceled.status,beforeCancel.status);
 assert.deepEqual(canceled.items.data.map(x=>x.current_period_end),originalPeriods);
 assert.ok(canceled.cancel_at===null||canceled.cancel_at===originalPeriods[0],"no renewal scheduled after the original paid period");
 const updatedEvents=await stripe.events.list({type:"customer.subscription.updated",limit:50,created:{gte:Math.floor(order.created_at.getTime()/1000)}});
 const changed=updatedEvents.data.find(x=>x.data.object.id===subId&&x.data.object.cancel_at_period_end===true);
 assert.ok(changed);await syncSubscription(stripe,subId,await stripe.events.retrieve(changed.id),syncDb);
 assert.equal((await membership()).allowed,true);
 const after=await (await portal.GET(request("/api/billing/account"))).json();assert.equal(after.subscription.cancel_at_period_end,true);assert.equal(after.subscription.paid_until,status.subscription.paid_until);
 // Expiry proof is a local time-boundary fixture, never edit a Stripe real period.
 await q("update private.billing_subscriptions set paid_until=now()-interval '1 second' where user_id=$1",[user]);
 assert.equal((await membership()).allowed,false);
 console.log("PASS route+PG16+test Stripe Checkout, provider event sync, isolated period-end cancellation;" +
 (requireForwarding?" exact signed CLI delivery passed;":" genuine signed delivery unverified;") +
 " hosted portal UI cancellation verified, actual future non-renewal not observed; real signup separate; PG16 reconciliation race checks are not provider proof");
} catch {
 console.error("FAIL isolated Stripe acceptance at "+phase+"; inspect sandbox request status privately, never print raw error/session/credentials");process.exitCode=1;
} finally {
 if(forwardServer)await new Promise(resolve=>forwardServer.close(resolve));
 globalThis.fetch=realFetch;
 if(verified&&connected&&!sessionId){try{
   const persisted=await one("select id,checkout_id,created_at from private.billing_orders where user_id=$1 order by created_at desc limit 1",[user]);
   if(persisted?.checkout_id?.startsWith("cs_test_"))sessionId=persisted.checkout_id;
   else if(persisted){
     // A session might have been created just before a lost response/link. Read
     // only recent sandbox sessions, accept exact synthetic identity, no guessing.
     const page=await stripe.checkout.sessions.list({limit:100,created:{gte:Math.floor(persisted.created_at.getTime()/1000)}});
     const matches=page.data.filter(s=>s.livemode===false&&s.client_reference_id===user&&s.metadata?.order_id===persisted.id&&s.metadata?.user_id===user);
     if(page.has_more||matches.length>1){console.error("Synthetic session cleanup needs operator review");process.exitCode=1;}
     else if(matches.length===1)sessionId=matches[0].id;
   }
 }catch{/* Setup may have failed before billing schema creation. */}}
 if(verified&&sessionId&&!subId){try{const s=await stripe.checkout.sessions.retrieve(sessionId);if(s.livemode===false&&s.client_reference_id===user){if(s.status==="open")await stripe.checkout.sessions.expire(sessionId);else subId=idOf(s.subscription);}}catch{console.error("Synthetic session cleanup needs operator review");process.exitCode=1;}}
 if(verified&&subId){try{const sub=await stripe.subscriptions.retrieve(subId);if(sub.livemode===false&&sub.metadata.user_id===user&&sub.status!=="canceled")await stripe.subscriptions.cancel(subId);}catch{console.error("Synthetic subscription cleanup needs operator review");process.exitCode=1;}}
 if(connected){try{await raw("rollback");}catch{}await db.end();}
 // Dedicated PG service is destroyed by the manual runner. Never reuse it.
}

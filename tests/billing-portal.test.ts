import test from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import {assertSafeMembershipPortal, findMembershipPortal, membershipPortalSession, portalReturnUrl} from "../src/lib/billing-portal";

const origin="https://vegasquant.app", returnUrl=origin+"/membership", customer="cus_fixture";
const tagged=(overrides:Record<string,unknown>={}):Stripe.BillingPortal.Configuration=>({
  id:"bpc_fixture",object:"billing_portal.configuration",active:true,livemode:false,
  metadata:{vegas_quant:"membership-v1"},
  features:{subscription_cancel:{enabled:true,mode:"at_period_end",proration_behavior:"none"},
    subscription_update:{enabled:false}},...overrides,
} as unknown as Stripe.BillingPortal.Configuration);
const portal=(overrides:Record<string,unknown>={}):Stripe.BillingPortal.Session=>({
  id:"bps_fixture",object:"billing_portal.session",livemode:false,customer,
  configuration:"bpc_fixture",return_url:returnUrl,url:"https://billing.stripe.com/p/session?secret=fixture",
  ...overrides,
} as unknown as Stripe.BillingPortal.Session);
type Configs=Parameters<typeof membershipPortalSession>[0];
type Sessions=Parameters<typeof membershipPortalSession>[1];
const page=(data:Stripe.BillingPortal.Configuration[],has_more=false)=>({data,has_more});
function fixture(pages:Array<ReturnType<typeof page>>,created=tagged(),returned=portal()){
 const calls:{kind:string,params?:unknown,options?:unknown}[]=[];
 const configs={
   list:async(params:unknown)=>{calls.push({kind:"list",params});return pages[calls.filter(c=>c.kind==="list").length-1]},
   create:async(params:unknown,options:unknown)=>{calls.push({kind:"create-config",params,options});return created},
 } as unknown as Configs;
 const sessions={create:async(params:unknown)=>{calls.push({kind:"create-session",params});return returned}} as unknown as Sessions;
 return {configs,sessions,calls};
}
function issue(f:ReturnType<typeof fixture>, account=customer, host=origin, mode:"test"|"live"="test"){
 return membershipPortalSession(f.configs,f.sessions,account,host,mode);
}
test("exact safe tagged configuration is reused without any provider config mutation",async()=>{
 const other=tagged({id:"bpc_other",metadata:{},features:{}}), f=fixture([page([other],true),page([tagged()])]);
 assert.equal(await issue(f),portal().url);
 assert.deepEqual(f.calls,[{kind:"list",params:{active:true,limit:100}},
 {kind:"list",params:{active:true,limit:100,starting_after:"bpc_other"}},
 {kind:"create-session",params:{configuration:"bpc_fixture",customer,return_url:returnUrl}}]);
});
test("unsafe or malformed tagged config cannot issue session, recreate or silently fall through",async()=>{
 const cancel=tagged().features.subscription_cancel, update=tagged().features.subscription_update;
 for(const candidate of [
  tagged({active:false}),tagged({livemode:true}),tagged({object:"wrong"}),
  tagged({features:{}}),
  tagged({features:{subscription_cancel:{...cancel,enabled:false},subscription_update:update}}),
  tagged({features:{subscription_cancel:{...cancel,mode:"immediately"},subscription_update:update}}),
  tagged({features:{subscription_cancel:{...cancel,proration_behavior:"create_prorations"},subscription_update:update}}),
  tagged({features:{subscription_cancel:cancel,subscription_update:{enabled:true}}}),
  tagged({features:{subscription_cancel:cancel,subscription_update:{}}}),
 ]){
  const f=fixture([page([candidate])]);
  await assert.rejects(issue(f),/Unsafe membership portal/);
  assert.deepEqual(f.calls.map(c=>c.kind),["list"]);
 }
 const wrong=fixture([page([tagged({id:"wrong"})])]);
 await assert.rejects(issue(wrong),/Malformed portal/);
 const duplicate=fixture([page([tagged()],true),page([tagged({id:"bpc_duplicate"})])]);
 await assert.rejects(issue(duplicate),/Ambiguous/);
 assert.deepEqual(duplicate.calls.map(c=>c.kind),["list","list"]);
 const incomplete=fixture(Array.from({length:5},(_,i)=>page([tagged({id:"bpc_other"+i,metadata:{}})],true)));
 await assert.rejects(issue(incomplete),/Incomplete/);
 assert.equal(incomplete.calls.length,5);
 const empty=fixture([page([],true)]);
 await assert.rejects(issue(empty),/pagination/);
});
test("only fully enumerated absence creates explicit safe cancellation policy; validates resulting config",async()=>{
 const f=fixture([page([]),page([tagged()])]);
 await issue(f);
 assert.deepEqual(f.calls.map(c=>c.kind),["list","create-config","list","create-session"]);
 const params=f.calls[1].params as Stripe.BillingPortal.ConfigurationCreateParams;
 assert.deepEqual(params.features.subscription_cancel,{enabled:true,mode:"at_period_end",proration_behavior:"none"});
 assert.deepEqual(params.features.subscription_update,{enabled:false,default_allowed_updates:[],proration_behavior:"none"});
 assert.equal(params.default_return_url,returnUrl);
 assert.deepEqual(params.login_page,{enabled:false});
 assert.deepEqual(f.calls[1].options,{idempotencyKey:"vq-portal-membership-safe-v2"});
 const bad=fixture([page([])],tagged({livemode:true}));
 await assert.rejects(issue(bad),/Unsafe/);
 assert.deepEqual(bad.calls.map(c=>c.kind),["list","create-config"]);
 const race=fixture([page([]),page([tagged(),tagged({id:"bpc_duplicate"})])]);
 await assert.rejects(issue(race),/Ambiguous/);assert.deepEqual(race.calls.map(c=>c.kind),["list","create-config","list"]);
 const missing=fixture([page([]),page([])]);await assert.rejects(issue(missing),/uniquely confirmed/);
});
test("session must match exact customer, mode, config, return link and Stripe-hosted HTTPS",async()=>{
 for(const overrides of [
  {customer:"cus_different"},{configuration:"bpc_other"},{livemode:true},
  {return_url:"https://untrusted.invalid/membership"},{return_url:null},{object:"wrong"},
  {id:"wrong"},{url:"http://billing.stripe.com/p/session"},{url:"https://billing.stripe.com.untrusted.invalid/p/session"},
  {url:"https://other.invalid/p/session"},{url:"https://user@billing.stripe.com/p/session"},
  {url:undefined},
 ]){
   const f=fixture([page([tagged()])],tagged(),portal(overrides));
   await assert.rejects(issue(f));
   assert.deepEqual(f.calls.map(c=>c.kind),["list","create-session"]);
 }
 const live=fixture([page([tagged({livemode:true})])],tagged(),portal({livemode:true}));
 assert.equal(await issue(live,customer,origin,"live"),portal().url);
 for(const bad of ["http://vegasquant.app","https://vegasquant.app/path","https://user@vegasquant.app","file:///tmp/bad"]){
   const f=fixture([page([])]);await assert.rejects(issue(f,customer,bad));assert.equal(f.calls.length,0);
 }
 const unknown=fixture([page([])]);await assert.rejects(issue(unknown,"unknown"));assert.equal(unknown.calls.length,0);
 assert.equal(portalReturnUrl("http://127.0.0.1:3100","test"),"http://127.0.0.1:3100/membership");
 assert.throws(()=>portalReturnUrl("http://127.0.0.1:3100","live"));
});
test("preflight rejects unsafe config before new customer session and allows clean absence only", async()=>{
 const bad=fixture([page([tagged({metadata:{vegas_quant:"membership-v1"},features:null})])]);
 await assert.rejects(findMembershipPortal(bad.configs,"test"));
 assert.equal(bad.calls.length,1);
 assert.equal(await findMembershipPortal(fixture([page([])]).configs,"test"),null);
 assert.equal(assertSafeMembershipPortal(tagged(),"test").id,"bpc_fixture");
});

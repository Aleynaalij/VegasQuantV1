import test from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import { checkoutReservation, checkoutSessionForOrder, terminalExpiredCheckout } from "../src/lib/checkout-session";

const created=Date.parse("2026-12-29T12:00:00.500Z");
const start=Math.floor(created/1000);
const v2Order={
 id:"order-a",user_id:"member-a",plan:"monthly",amount:999,
 created_at:new Date(created).toISOString(),checkout_id:null as string|null,
 checkout_session_expires_at:(start+31*60) as number|null,
};
const expected=(order=v2Order):Stripe.Checkout.Session => ({
 id:"cs_test_fixture",livemode:false,client_reference_id:order.user_id,
 metadata:{order_id:order.id,user_id:order.user_id,mode:"test"},
 mode:"subscription",currency:"usd",amount_total:order.amount,
 expires_at:order.checkout_session_expires_at??start+1800,
 status:"open",payment_status:"unpaid",url:"https://checkout.stripe.com/c/pay/fixture",
} as unknown as Stripe.Checkout.Session);
const params={mode:"subscription",metadata:{order_id:v2Order.id}} as const;
type Sessions=Parameters<typeof checkoutSessionForOrder>[0];
function mock(session:Stripe.Checkout.Session, error=false){
 const calls:Array<{kind:string,id?:string,expiry?:number,key?:string}>=[];
 const sessions={
   create:async(p:Stripe.Checkout.SessionCreateParams,o:Stripe.RequestOptions)=>{
     calls.push({kind:"create",expiry:p.expires_at,key:o.idempotencyKey});
     if(error) throw Error("Provider minimum expiration");
     return session;
   },
   retrieve:async(id:string)=>{
     calls.push({kind:"retrieve",id});return session;
   },
 } as unknown as Sessions;
 return {sessions,calls};
}

test("new immutable expiry satisfies normal provider delay and never exceeds existing 31-minute hold",()=>{
 const at=created+1500;
 const r=checkoutReservation(v2Order,at)!;
 assert.equal(r.expiry,start+1860); assert.equal(r.holdUntil,created+1860_000);
 assert.ok(r.expiry-Math.floor(at/1000)>=1800);
 assert.ok(r.expiry*1000<=r.holdUntil);
 assert.ok(checkoutReservation(v2Order,r.expiry*1000-1));
 assert.equal(checkoutReservation(v2Order,r.expiry*1000),null);
 assert.equal(checkoutReservation(v2Order,r.holdUntil),null);
 assert.throws(()=>checkoutReservation({...v2Order,checkout_session_expires_at:start+1861},at),/Invalid checkout expiry/);
 assert.throws(()=>checkoutReservation({...v2Order,checkout_session_expires_at:undefined as never},at),/Invalid checkout expiry/);
 const legacy={...v2Order,checkout_session_expires_at:null};
 assert.equal(checkoutReservation(legacy,at)?.expiry,start+1800);
 assert.equal(checkoutReservation(legacy,start*1000+1800_000),null);
});

test("unlinked provider retries keep identical expiry and idempotency key, even after minimum is no longer feasible",async()=>{
 const {sessions,calls}=mock(expected());
 const opts={userId:"member-a",mode:"test" as const,recurring:true,now:()=>created+1500};
 await checkoutSessionForOrder(sessions,v2Order,opts,params);
 await checkoutSessionForOrder(sessions,v2Order,{...opts,now:()=>created+90_000},params);
 assert.deepEqual(calls,[{kind:"create",expiry:start+1860,key:"vq-order-order-a"},{kind:"create",expiry:start+1860,key:"vq-order-order-a"}]);
 const refused=mock(expected(),true);
 await assert.rejects(checkoutSessionForOrder(refused.sessions,v2Order,{...opts,now:()=>created+90_000},params),/Provider minimum/);
 assert.deepEqual(refused.calls,[{kind:"create",expiry:start+1860,key:"vq-order-order-a"}],"no alternate expiry or idempotency key");
 const legacy={...v2Order,checkout_session_expires_at:null};
 const old=mock(expected(legacy));
 assert.equal(await checkoutSessionForOrder(old.sessions,legacy,opts,params),null);
 assert.deepEqual(old.calls,[],"legacy unlinked request bytes cannot reliably be reconstructed");
});

test("linked sessions are retrieved without creating, extending, or reopening payment",async()=>{
 const linked={...v2Order,checkout_id:"cs_test_fixture"};
 const opts={userId:"member-a",mode:"test" as const,recurring:true,now:()=>created+1500};
 const active=mock(expected(linked));
 assert.equal((await checkoutSessionForOrder(active.sessions,linked,opts,params))?.id,linked.checkout_id);
 assert.deepEqual(active.calls,[{kind:"retrieve",id:linked.checkout_id}]);
 // A provider-complete payment whose webhook has not delivered stays blocked.
 // This tests the current reservation only; cross-order reconciliation after
 // the existing hold has elapsed is a separate, unverified lifecycle gate.
 for(const overrides of [
  {status:"complete",payment_status:"paid",url:null},
  {status:"expired",url:null},
  {payment_status:"paid"},
 ] as const){
  const stub=mock({...expected(linked),...overrides});
  assert.equal(await checkoutSessionForOrder(stub.sessions,linked,opts,params),null);
  assert.deepEqual(stub.calls,[{kind:"retrieve",id:linked.checkout_id}]);
 }
 for(const overrides of [
  {client_reference_id:"different-user"},
  {metadata:{...expected(linked).metadata,user_id:"different-user"}},
  {metadata:{...expected(linked).metadata,order_id:"different-order"}},
  {amount_total:500},{expires_at:start+1861},{livemode:true},
  {id:"cs_test_other"},{currency:"cad"},{mode:"payment"},
  {url:"https://example.invalid/pay"},
 ] as Partial<Stripe.Checkout.Session>[]){
  const stub=mock({...expected(linked),...overrides});
  await assert.rejects(checkoutSessionForOrder(stub.sessions,linked,opts,params));
  assert.deepEqual(stub.calls,[{kind:"retrieve",id:linked.checkout_id}]);
 }
 const wrong=mock(expected());
 await assert.rejects(checkoutSessionForOrder(wrong.sessions,{...linked,user_id:"other"},opts,params),/Invalid checkout order/);
 assert.equal(wrong.calls.length,0);
 const legacy={...linked,checkout_session_expires_at:null};
 const old=mock(expected(legacy));
 assert.equal((await checkoutSessionForOrder(old.sessions,legacy,opts,params))?.id,legacy.checkout_id);
 assert.deepEqual(old.calls,[{kind:"retrieve",id:legacy.checkout_id}]);
});

test("response arriving at expiration or reservation end never returns a checkout URL",async()=>{
 const stub=mock(expected());
 let now=start*1000+1859_999;
 const opts={userId:"member-a",mode:"test" as const,recurring:true,now:()=>{
  const t=now;now=created+1860_000;return t;
 }};
 assert.equal(await checkoutSessionForOrder(stub.sessions,v2Order,opts,params),null);
 assert.equal(stub.calls.length,1);
 const stale=mock(expected());
 assert.equal(await checkoutSessionForOrder(stale.sessions,v2Order,{...opts,now:()=>created+1860_000},params),null);
 assert.equal(stale.calls.length,0);
});

const terminal=(order=v2Order): Stripe.Checkout.Session=>({
 ...expected(order),created:start+2,status:"expired",payment_status:"unpaid",url:null,
 subscription:null,payment_intent:null,setup_intent:null,invoice:null,after_expiration:null,recovered_from:null,
});
type R=Parameters<typeof terminalExpiredCheckout>[0];
function recovery(pages:Array<{data:Stripe.Checkout.Session[];has_more:boolean}>,value:Stripe.Checkout.Session,fail=false){
 const calls:Array<{kind:string,filter?:Stripe.Checkout.SessionListParams,id?:string}>=[];
 const sessions={
  list:async(filter:Stripe.Checkout.SessionListParams)=>{
   calls.push({kind:"list",filter});if(fail)throw Error("provider unavailable");
   return pages[calls.filter(x=>x.kind==="list").length-1];
  },
  retrieve:async(id:string)=>{
   calls.push({kind:"retrieve",id});if(fail)throw Error("provider unavailable");
   return value;
  },
 } as unknown as R;
 return {sessions,calls};
}
const overdue={userId:"member-a",mode:"test" as const,now:()=>created+1860_000};
test("only exact terminal-expired linked provider evidence can release stale reservation",async()=>{
 const linked={...v2Order,checkout_id:"cs_test_fixture"};
 let r=recovery([],terminal(linked));
 assert.equal(await terminalExpiredCheckout(r.sessions,linked,overdue),linked.checkout_id);
 assert.deepEqual(r.calls,[{kind:"retrieve",id:linked.checkout_id}]);
 r=recovery([],terminal(linked));
 assert.equal(await terminalExpiredCheckout(r.sessions,linked,{...overdue,now:()=>created+1859_999}),null);
 assert.equal(r.calls.length,0);
 // Unknown, open, completed, paid, recovery-enabled and stale/malformed
 // timestamps/objects do not authorize release. Missing fields are not null.
 for(const overrides of [
  {status:"open"},{status:"complete"},{payment_status:"paid"},
  {subscription:"sub_other"},{payment_intent:"pi_other"},{setup_intent:"seti_other"},
  {invoice:"in_other"},{after_expiration:{}},{recovered_from:"cs_test_old"},
  {subscription:undefined},{created:undefined},{status:undefined},
 ] as Partial<Stripe.Checkout.Session>[]){
   const r=recovery([],{...terminal(linked),...overrides});
   assert.equal(await terminalExpiredCheckout(r.sessions,linked,overdue),null);
 }
 for(const overrides of [
  {id:"cs_test_other"},{livemode:true},{amount_total:500},
  {currency:"cad"},{client_reference_id:"other"},
  {metadata:{...terminal(linked).metadata,order_id:"other"}},
  {expires_at:start+1859},
 ] as Partial<Stripe.Checkout.Session>[]){
   const r=recovery([],{...terminal(linked),...overrides});
   await assert.rejects(terminalExpiredCheckout(r.sessions,linked,overdue));
 }
 await assert.rejects(terminalExpiredCheckout(recovery([],terminal(linked),true).sessions,linked,overdue),/provider unavailable/);
});

test("lost link: bounded exact positive receipt, fresh retrieval, no release on empty or incomplete listing",async()=>{
 const exact=terminal(),other={...terminal(),id:"cs_test_unrelated",metadata:{order_id:"other",user_id:"other"}};
 let r=recovery([{data:[other],has_more:true},{data:[exact],has_more:false}],exact);
 assert.equal(await terminalExpiredCheckout(r.sessions,v2Order,overdue),exact.id);
 assert.deepEqual(r.calls,[{kind:"list",filter:{limit:100,created:{gte:start-60,lte:start+1860}}},
 {kind:"list",filter:{limit:100,created:{gte:start-60,lte:start+1860},starting_after:other.id}},
 {kind:"retrieve",id:exact.id}]);
 r=recovery([{data:[other],has_more:false}],exact);
 assert.equal(await terminalExpiredCheckout(r.sessions,v2Order,overdue),null);
 assert.equal(r.calls.length,1);
 r=recovery(Array.from({length:5},(_,i)=>({data:[{...other,id:"cs_test_page_"+i}],has_more:true})),exact);
 assert.equal(await terminalExpiredCheckout(r.sessions,v2Order,overdue),null);
 assert.equal(r.calls.length,5);
 r=recovery([{data:[exact,{...exact,id:"cs_test_another"}],has_more:false}],exact);
 assert.equal(await terminalExpiredCheckout(r.sessions,v2Order,overdue),null);
 r=recovery([{data:[exact],has_more:false}],{...exact,status:"complete",payment_status:"paid"});
 assert.equal(await terminalExpiredCheckout(r.sessions,v2Order,overdue),null);
 r=recovery([{data:[{...exact,metadata:{...exact.metadata,user_id:"wrong"}}],has_more:false}],exact);
 await assert.rejects(terminalExpiredCheckout(r.sessions,v2Order,overdue));
 r=recovery([{data:[],has_more:true}],exact);
 await assert.rejects(terminalExpiredCheckout(r.sessions,v2Order,overdue),/pagination/);
 await assert.rejects(terminalExpiredCheckout(recovery([],exact,true).sessions,v2Order,overdue),/provider unavailable/);
});

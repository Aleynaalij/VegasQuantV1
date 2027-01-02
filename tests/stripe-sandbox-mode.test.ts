import test from "node:test";
import assert from "node:assert/strict";
import {billingEnabled,restrictedSandboxEnabled,verifyRestrictedSandboxAccount} from "../src/lib/billing-server";

const defaults = {
  BILLING_ENABLED:"true", STRIPE_MODE:"test", STRIPE_SECRET_KEY:"rk_test_synthetic", STRIPE_WEBHOOK_SECRET:"fixture",
  SUPABASE_SERVICE_ROLE_KEY:"fixture", VQ_STRIPE_SANDBOX_ACCEPTANCE:"true",
  STRIPE_SANDBOX_ACCOUNT_ID:"acct_1ULCigB6XHJ0LCNq", APP_URL:"http://127.0.0.1:3100", NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54321",
  STRIPE_LIVE_APPROVED:"false",
};
async function env(overrides: Record<string,string|undefined>, callback:()=>void|Promise<void>){
  const prev={...process.env};
  try{
    for(const [k,v] of Object.entries({...defaults,...overrides})) if(v===undefined) delete process.env[k]; else process.env[k]=v;
    await callback();
  } finally {for(const k of Object.keys(defaults)) if(prev[k]===undefined) delete process.env[k]; else process.env[k]=prev[k];}
}
test("restricted sandbox key is explicit test/loopback only and preserves ordinary key gates",async()=>{
 await env({},()=>{assert.equal(restrictedSandboxEnabled(),true);assert.equal(billingEnabled(),true);});
 for(const o of [
   {STRIPE_MODE:"live",STRIPE_LIVE_APPROVED:"true"},{STRIPE_MODE:undefined},{STRIPE_MODE:"typo"},
   {APP_URL:"https://vegasquant.app"},{NEXT_PUBLIC_SUPABASE_URL:"https://uowearboulykfcwnuirn.supabase.co"},
   {VQ_STRIPE_SANDBOX_ACCEPTANCE:"false"},{STRIPE_SANDBOX_ACCOUNT_ID:"acct_wrong"},{BILLING_ENABLED:"false"},
   {STRIPE_WEBHOOK_SECRET:undefined},{SUPABASE_SERVICE_ROLE_KEY:undefined},{STRIPE_SECRET_KEY:"rk_live_invalid"},
 ]) await env(o,()=>{assert.equal(billingEnabled(),false);});
 await env({STRIPE_SECRET_KEY:"sk_live_fixture",STRIPE_MODE:"live",STRIPE_LIVE_APPROVED:"true"},()=>assert.equal(billingEnabled(),true));
 await env({STRIPE_SECRET_KEY:"sk_live_fixture",STRIPE_MODE:"live",STRIPE_LIVE_APPROVED:"false"},()=>assert.equal(billingEnabled(),false));
 await env({STRIPE_SECRET_KEY:"sk_test_fixture",STRIPE_MODE:"test",APP_URL:"https://example.test"},()=>assert.equal(billingEnabled(),true));
});
test("restricted account preflight requires the actual authorized Stripe account and fails closed",async()=>{
 const original=globalThis.fetch;
 try{
   let requests=0;
   globalThis.fetch=async(input,init)=>{
      requests++; assert.equal(String(input),"https://api.stripe.com/v1/account");
      assert.equal(new Headers(init?.headers).get("Authorization"),"Bearer rk_test_synthetic");
      assert.equal(init?.redirect,"error");
      return Response.json({id:"acct_other"});
   };
   await env({},async()=>{await assert.rejects(verifyRestrictedSandboxAccount,/mismatch/);});
   await env({STRIPE_MODE:"live"},async()=>{await assert.rejects(verifyRestrictedSandboxAccount,/isolated/);});
   assert.equal(requests,1);
   globalThis.fetch=async()=>Response.json({id:"acct_1ULCigB6XHJ0LCNq"});
   await env({},async()=>{await verifyRestrictedSandboxAccount()});
   globalThis.fetch=async()=>{throw Error("network forbidden")};
   await env({STRIPE_SECRET_KEY:"sk_live_fixture"},async()=>{await verifyRestrictedSandboxAccount()});
 } finally {globalThis.fetch=original;}
});
test("Stripe Checkout minimum is 30 minutes from provider session creation, not order creation",()=>{
 const orderCreated=Date.parse("2026-12-29T12:00:00.500Z");
 const requested=Math.floor(orderCreated/1000)+1800;
 const delivered=Math.floor((orderCreated+1500)/1000);
 assert.equal(requested-delivered,1798);
 assert.ok(requested-delivered<1800);
 // This historical legacy calculation demonstrates the documented risk, not an
 // actual Stripe API rejection. New v2 reservations have separate boundary tests.
});

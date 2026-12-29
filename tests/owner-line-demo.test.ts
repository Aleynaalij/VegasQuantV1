import assert from "node:assert/strict";
import { test } from "node:test";
import { ownerLineDemoResponse } from "../src/lib/owner-line-demo-server";
const owner="11111111-1111-4111-8111-111111111111", other="22222222-2222-4222-8222-222222222222";
const env={VERCEL_ENV:"production",HOME2_PRODUCTION:"default",HOME2_OWNER_IDS:owner,NEXT_PUBLIC_SUPABASE_URL:"https://uowearboulykfcwnuirn.supabase.co",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"sb_publishable_fixture"};
const token=(extra:Record<string,unknown>={})=>[
  Buffer.from("{}").toString("base64url"),
  Buffer.from(JSON.stringify({sub:owner,session_id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",role:"authenticated",aal:"aal2",exp:Math.floor(Date.now()/1000)+3600,...extra})).toString("base64url"),
  "signature"
].join(".");
const req=(t:string|null=token(),origin="https://vegasquant.app",host="https://vegasquant.app")=>new Request(host+"/api/consumer/owner-line-demo",{method:"POST",headers:{Origin:origin,...(t?{Authorization:"Bearer "+t}:{})}});
const user={id:owner,is_anonymous:false,email_confirmed_at:"2026-01-01T00:00:00Z"};
const counts={unread:0,unviewed:0,messages:0};
test("owner demo requires server confirmed allowlisted MFA and live guarded read, no data returned",async()=>{
  const calls:string[]=[];
  const authorized=req();
  const response=await ownerLineDemoResponse(authorized,env,async(input,init)=>{
    calls.push(String(input));assert.equal(init?.cache,"no-store");assert.equal(init?.redirect,"error");
    assert.equal(new Headers(init?.headers).get("authorization"),authorized.headers.get("authorization"));
    if(calls.length===1)return Response.json(user);
    assert.equal(init?.method,"POST");assert.equal(init?.body,"{}");return Response.json(counts);
  });
  assert.deepEqual(calls,[env.NEXT_PUBLIC_SUPABASE_URL+"/auth/v1/user",env.NEXT_PUBLIC_SUPABASE_URL+"/rest/v1/rpc/notification_drawer_counts_v1"]);
  assert.equal(response.status,200);assert.equal(response.headers.get("cache-control"),"private, no-store");
  const body=await response.json();assert.equal(body.enabled,true);assert.match(body.demo.matchup,/Sample/);assert.equal(body.demo.line,"Sample City Moneyline");assert.match(body.demo.book,/Mock/);assert.doesNotMatch(JSON.stringify(body),/unread|unviewed|messages|verified pick|FanDuel/);
});
test("guest, normal signed-in member, AAL1, expired, dark, staging, query spoof and cross origin cannot receive demo",async()=>{
  const cases:[Request,Record<string,string|undefined>][]=[
    [req(null),env],[req(token({sub:other})),env],[req(token({aal:"aal1"})),env],
    [req(token({exp:1})),env],[req(token({session_id:undefined})),env],
    [req(token({role:"service_role"})),env],[req(token({is_anonymous:true})),env],
    [req(),{...env,HOME2_OWNER_IDS:undefined}],[req(),{...env,VERCEL_ENV:"preview"}],
    [req(),{...env,VQ_COMBINED_STAGE_BUILD:"1"}],[req(token(),"https://attacker.invalid"),env],
    [req(token(),"https://preview.vercel.app","https://preview.vercel.app"),env],
    [new Request("https://vegasquant.app/api/consumer/owner-line-demo?lineDemo=1&owner="+owner,{method:"POST",headers:{Origin:"https://vegasquant.app",Cookie:"owner="+owner}}),env]
  ];
  let calls=0;
  for(const [r,e] of cases){const result=await ownerLineDemoResponse(r,e,async()=>{calls++;throw Error("not authorized")});assert.equal(result.status,404);assert.deepEqual(await result.json(),{enabled:false});}
  assert.equal(calls,0);
});
test("forged identity, denied/revoked guard, malformed guard and network error all fail closed",async()=>{
  for(const replies of [
    [Response.json({...user,id:other})],
    [Response.json({code:"session_not_found"},{status:403})],
    [Response.json(user),Response.json({code:"42501"},{status:403})],
    [Response.json(user),Response.json({unread:0,unviewed:0})],
    [Response.json(user),Response.json({...counts,messages:"0"})]
  ]){
    let i=0;const r=await ownerLineDemoResponse(req(),env,async()=>replies[i++]);assert.equal(r.status,404);assert.deepEqual(await r.json(),{enabled:false});assert.equal(i,replies.length);
  }
  const r=await ownerLineDemoResponse(req(),env,async()=>{throw Error("offline")});
  assert.equal(r.status,404);
});

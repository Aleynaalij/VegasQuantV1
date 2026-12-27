import test from "node:test";
import assert from "node:assert/strict";
import {createHash,generateKeyPairSync,randomUUID,sign} from "node:crypto";
import {boundShadowPlan,type TrustedShadowMaterial} from "../scripts/oddsmaker/approved-shadow-pilot.ts";
import {approvalBytes,manifestBytes,runProtectedShadowFixture,runProtectedShadowPilot,verifyProtectedDatabaseIdentity,runProtectedBaselineCapture,baselineManifestBytes,baselineApprovalBytes,baselineScope,baselineScopeHash,protectedScopeHash,type BrokerDispatchRequest} from "../scripts/oddsmaker/protected-shadow-runner.ts";
import {runProtectedTwoStep} from "../scripts/oddsmaker/protected-two-step.ts";
import {loadBrokerOnlyRuntime} from "../scripts/oddsmaker/protected-runtime-boundary.ts";
import {DatabaseSync} from "node:sqlite";
import {brokerBridgeClient,brokerBridgeHandler} from "../scripts/oddsmaker/scoped-broker-bridge.ts";
import {createScopedBroker,readBrokerReceipt,initializeBrokerLedger} from "../scripts/oddsmaker/scoped-credential-broker.ts";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const now="2026-12-26T20:00:00.000Z",tip="2026-12-26T21:00:00.000Z",expires="2026-12-26T20:10:00.000Z";
const sha=(v:Uint8Array|string)=>createHash("sha256").update(v).digest("hex");
const canonical=(v:unknown):string=>v===null||typeof v!=="object"?JSON.stringify(v):Array.isArray(v)?"["+v.map(canonical).join(",")+"]":"{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+canonical((v as Record<string,unknown>)[k])).join(",")+"}";
const key1=generateKeyPairSync("ed25519"),key2=generateKeyPairSync("ed25519");
function fixture(){
 const original=Buffer.from("private original synthetic bytes");
 const material:TrustedShadowMaterial={pick:{candidateId:"fixture-candidate",sport:"nba",fixtureId:"nba-fixture",subjectId:"nba-subject",market:"player_points",period:"full",side:"over",line:"11.5",book:"fanduel",americanOdds:-175,quoteObservedAt:now,availabilityVerifiedAt:now,startsAt:tip},rawDraftId:"a".repeat(64),sourceObservationId:"fixture-observation",originalReceiptHash:sha(original),fixtureId:"nba-fixture",subjectId:"nba-subject",providerEventId:"b".repeat(32),athleteName:"Synthetic Player",home:"Synthetic Home",away:"Synthetic Away",providerLine:"11.5",sourceBook:"fanduel",sourcePrice:-175,sourceStartsAt:tip};
 const manifest={version:"oddsmaker-shadow-material/v1" as const,execution:"OFFLINE_SYNTHETIC" as const,principal:"independent",material,issuedAt:now,expiresAt:expires};
 const plan=boundShadowPlan([[material]]);
 const approval={version:"oddsmaker-shadow-owner/v1" as const,principal:"owner",approvalId:randomUUID(),environmentId:randomUUID(),database:"oddsmaker_fixture" as const,execution:"OFFLINE_SYNTHETIC" as const,operatorSession:"fixture-op",observerSession:"fixture-obs",policyVersion:2,manifestHash:sha(manifestBytes(manifest)),scopeHash:sha(canonical(plan)),issuedAt:now,expiresAt:expires,maxCredits:1 as const};
 return {input:{approval:{body:approval,signature:sign(null,approvalBytes(approval),key1.privateKey).toString("base64")},manifest:{body:manifest,signature:sign(null,manifestBytes(manifest),key2.privateKey).toString("base64")},originalBytes:original},plan};
}
function mock(f=fixture(),opts:{uncommitted?:boolean;quota?:string|null;wrongRole?:boolean;redirect?:boolean;wrongCost?:boolean;failedCustody?:boolean;changedCounts?:boolean;latePreflight?:boolean;lateSecret?:boolean;restrictedLogin?:boolean;dedicatedLogin?:boolean;multiple?:boolean;pairDenied?:boolean}={}){
 const calls:string[]=[],committed:string[]=[],claim=randomUUID();let pending="",dispatch=0,retained=0,secretReads=0,clockNow=now,pendingId="",stored:Uint8Array|null=null;const claimIds=new Set<string>();
 const db=(role:"operator"|"observer")=>({async query<T=Record<string,unknown>>(s:string,p?:readonly unknown[]):Promise<{rows:T[]}>{
  calls.push(role+":"+s.slice(0,22));let row:unknown;
  if(s.includes("current_database() db"))row={db:"oddsmaker_fixture",role:opts.wrongRole&&role==="operator"?"service_role":"vq_oddsmaker_shadow_"+role,session:opts.dedicatedLogin?"vq_oddsmaker_shadow_"+role:role==="operator"?"fixture-op":"fixture-obs",restricted_login:opts.restrictedLogin===true,pid:role==="operator"?101:102,version:"170012",denied:true};
  else if(s.includes("two_step_preflight"))row={ok:!opts.pairDenied};
  else if(s.includes("shadow_preflight")){if(opts.latePreflight&&role==="observer"&&committed.includes("reserve"))clockNow=expires;row={ok:true};}
  else if(s.includes("shadow_counts"))row={counts:opts.changedCounts&&dispatch?[1,0,0,0,0]:[0,0,0,0,0]};
  else if(s==="BEGIN")pending="";
  else if(s==="COMMIT"){committed.push(pending);if(pending==="claim")claimIds.add(pendingId);pending="";}
  else if(s==="ROLLBACK")pending="";
  else if(s.includes("claim_shadow")){pendingId=String(p?.[0]);if(claimIds.has(pendingId)||(!opts.multiple&&committed.includes("claim")))throw Error("ALREADY");pending="claim";row={claim};}
  else if(s.includes("reserve_shadow")){pending="reserve";row={credits:1};}
  else if(s.includes("reservation_seen"))row={ok:committed.includes("reserve")&&!opts.uncommitted};
  else throw Error("UNEXPECTED_SQL");
  return {rows:row?[row as T]:[]};
 }});
 const runtime={mode:"MOCK_ONLY" as const,operator:db("operator"),observer:db("observer"),owner:{principal:"owner",publicKey:key1.publicKey},independent:{principal:"independent",publicKey:key2.publicKey},clock:()=>clockNow,
 async resolveSecret(ref:string){assert.equal(ref,"ODDS_API_REVIEWER_SECRET");assert(committed.includes("reserve"));secretReads++;if(opts.lateSecret)clockNow=expires;return "fixture-secret-not-real";},
 async fetchOnce(url:string,init:RequestInit){assert(committed.includes("reserve"));assert.equal(init.method,"GET");assert.equal(init.redirect,"error");assert.equal(new URL(url).searchParams.get("apiKey"),"fixture-secret-not-real");dispatch++;
 const m=f.input.manifest.body.material,raw=JSON.stringify({id:m.providerEventId,sport_key:"basketball_nba",home_team:m.home,away_team:m.away,commence_time:m.sourceStartsAt,bookmakers:[{key:m.sourceBook,markets:[{key:"player_points_alternate",last_update:now,outcomes:[{name:"Over",description:m.athleteName,point:11.5,price:-175}]}]}]});
 const headers=new Headers({"x-requests-used":"10","x-requests-remaining":"90"});if(opts.quota!==null)headers.set("x-requests-last",opts.wrongCost?"2":opts.quota??"1");
 const r=new Response(raw,{headers});Object.defineProperty(r,"url",{value:url});Object.defineProperty(r,"redirected",{value:!!opts.redirect});return r;
 },
 async retainPrivate(r:{raw:Uint8Array;sha256:string;redactedUrl:string}){assert.equal(sha(r.raw),r.sha256);assert(!r.redactedUrl.includes("fixture-secret"));retained++;stored=Uint8Array.from(r.raw);return {sha256:opts.failedCustody?"wrong":r.sha256,retained:true as const};}
 };
 return {runtime,calls,committed,raw:()=>stored,stats:()=>({dispatch,retained,secretReads})};
}
test("exact owner and independent synthetic manifest; committed reserve observed then one private mock HTTP receipt",async()=>{
 const f=fixture(),m=mock(f),r=await runProtectedShadowFixture(f.input,m.runtime);
 assert.equal(r.batch.creditsReserved,1);assert.equal(r.batch.publisherPermit,false);assert.equal(r.batch.receipts[0].disposition,"SHADOW_RECHECK");
 assert.deepEqual(m.committed,["claim","reserve"]);assert.deepEqual(m.stats(),{dispatch:1,retained:1,secretReads:1});
 assert.deepEqual(r.quota,{last:1,used:10,remaining:90});assert.match(r.receiptHash!,/^[a-f0-9]{64}$/);
 assert(!JSON.stringify(r).includes("fixture-secret"));
 await assert.rejects(runProtectedShadowFixture(f.input,m.runtime),/SQL_FAILURE/);assert.equal(m.stats().dispatch,1);
});
test("altered original, unsigned scope, wrong role and uncommitted reservation cannot call transport",async()=>{
 const f=fixture(),m=mock(f);
 await assert.rejects(runProtectedShadowFixture({...f.input,originalBytes:Buffer.from("wrong")},m.runtime),/ORIGINAL_CUSTODY/);
 const altered={...f.input,approval:{...f.input.approval,body:{...f.input.approval.body,policyVersion:99}}};
 await assert.rejects(runProtectedShadowFixture(altered,m.runtime),/SIGNATURE_OR_EXPIRY/);
 const realClaim={...f.input,approval:{...f.input.approval,body:{...f.input.approval.body,execution:"REAL" as const}}};
 await assert.rejects(runProtectedShadowPilot(realClaim,m.runtime),/SHADOW_SCOPE/);assert.equal(m.stats().dispatch,0);
 const wrong=mock(f,{wrongRole:true});await assert.rejects(runProtectedShadowFixture(f.input,wrong.runtime),/DATABASE_ISOLATION/);assert.equal(wrong.stats().secretReads,0);
 const unseen=mock(f,{uncommitted:true}),r=await runProtectedShadowFixture(f.input,unseen.runtime);
 assert.equal(r.batch.receipts[0].disposition,"HOLD");assert.equal(unseen.stats().secretReads,0);assert.equal(unseen.stats().dispatch,0);
});
test("missing or over-budget quota, redirect, failed private custody and publication-count change hold or stop without retry",async()=>{
 const f=fixture();
 for(const opts of [{quota:null},{wrongCost:true},{redirect:true},{failedCustody:true}]){
  const m=mock(f,opts),r=await runProtectedShadowFixture(f.input,m.runtime);assert.equal(r.batch.receipts[0].disposition,"HOLD");assert.equal(r.batch.publisherPermit,false);assert.equal(m.stats().dispatch,1);
 }
 const changed=mock(f,{changedCounts:true});await assert.rejects(runProtectedShadowFixture(f.input,changed.runtime),/PUBLICATION_CHANGED/);assert.equal(changed.stats().dispatch,1);
});

test("approval expiry crosses awaited preflight or secret read: committed debit remains, zero outbound",async()=>{
 const f=fixture();
 for(const opts of [{latePreflight:true},{lateSecret:true}]){
  const m=mock(f,opts),r=await runProtectedShadowFixture(f.input,m.runtime);
  assert.equal(r.batch.receipts[0].disposition,"HOLD");assert.equal(r.batch.publisherPermit,false);
  assert.deepEqual(m.committed,["claim","reserve"]);assert.equal(m.stats().dispatch,0);assert.equal(r.outboundRequests,0);assert.equal(m.stats().secretReads,opts.lateSecret?1:0);
 }
});
test("REAL role preflight refuses SET ROLE/elevated membership; exact dedicated restricted login accepted",async()=>{
 const f=fixture(),elevated=mock(f),denied=mock(f,{dedicatedLogin:true,restrictedLogin:false}),good=mock(f,{dedicatedLogin:true,restrictedLogin:true});
 await assert.rejects(verifyProtectedDatabaseIdentity(elevated.runtime.operator,"REAL","vq_oddsmaker_shadow_operator","fixture-op"),/DATABASE_ISOLATION/);
 await assert.rejects(verifyProtectedDatabaseIdentity(denied.runtime.operator,"REAL","vq_oddsmaker_shadow_operator","vq_oddsmaker_shadow_operator"),/DATABASE_ISOLATION/);
 const op=await verifyProtectedDatabaseIdentity(good.runtime.operator,"REAL","vq_oddsmaker_shadow_operator","vq_oddsmaker_shadow_operator");
 const ob=await verifyProtectedDatabaseIdentity(good.runtime.observer,"REAL","vq_oddsmaker_shadow_observer","vq_oddsmaker_shadow_observer");
 assert.notEqual(op.pid,ob.pid);assert.equal(good.stats().dispatch,0);
});

function baseline(f=fixture()){
 const {originalReceiptHash,...material}=f.input.manifest.body.material;
 const manifest={version:"oddsmaker-shadow-baseline-material/v1" as const,execution:"OFFLINE_SYNTHETIC" as const,principal:"independent",material,normalizedObservationHash:sha(f.input.originalBytes),issuedAt:now,expiresAt:expires};
 const approval={...f.input.approval.body,version:"oddsmaker-shadow-baseline-owner/v1" as const,pilotId:randomUUID(),manifestHash:sha(baselineManifestBytes(manifest)),scopeHash:baselineScopeHash(manifest)};
 return {approval:{body:approval,signature:sign(null,baselineApprovalBytes(approval),key1.privateKey).toString("base64")},manifest:{body:manifest,signature:sign(null,baselineManifestBytes(manifest),key2.privateKey).toString("base64")},normalizedObservationBytes:f.input.originalBytes};
}
test("two separate owner approvals, exact first raw custody then recheck, two credits maximum",async()=>{
 const f=fixture(),b=baseline(f),m=mock(f,{multiple:true});
 const result=await runProtectedTwoStep({baseline:b,runtime:m.runtime,async awaitRecheck(notice){
  const raw=m.raw()!;assert.equal(sha(raw),notice.baselineReceiptHash);assert.equal(m.stats().dispatch,1);
  const material={...f.input.manifest.body.material,originalReceiptHash:sha(raw)},manifest={...f.input.manifest.body,material};
  const approval={...f.input.approval.body,pilotId:b.approval.body.pilotId,approvalId:randomUUID(),manifestHash:sha(manifestBytes(manifest)),scopeHash:protectedScopeHash(material)};
  return {approval:{body:approval,signature:sign(null,approvalBytes(approval),key1.privateKey).toString("base64")},manifest:{body:manifest,signature:sign(null,manifestBytes(manifest),key2.privateKey).toString("base64")},originalBytes:raw};
 }});
 assert.equal(result.outcome,"SHADOW_RECHECK");assert.equal(result.publisherPermit,false);assert.equal(result.creditsReserved,2);assert.equal(result.requestsAttempted,2);assert.equal(result.outboundRequests,2);assert.equal(m.stats().dispatch,2);
 await assert.rejects(runProtectedBaselineCapture(b,m.runtime),/SQL_FAILURE/);assert.equal(m.stats().dispatch,2);
});
test("baseline quota discrepancy or absent second signed packet halts at one call",async()=>{
 const f=fixture(),b=baseline(f),bad=mock(f,{multiple:true,wrongCost:true});let requested=false;
 const r=await runProtectedTwoStep({baseline:b,runtime:bad.runtime,async awaitRecheck(){requested=true;return null;}});
 assert.equal(r.outcome,"HOLD");assert.equal(r.requestsAttempted,1);assert.equal(requested,false);assert.equal(bad.stats().dispatch,1);
 const good=mock(f,{multiple:true}),second=await runProtectedTwoStep({baseline:b,runtime:good.runtime,async awaitRecheck(){return null;}});
 assert.equal(second.outcome,"HOLD");assert.equal(second.requestsAttempted,1);assert.equal(good.stats().dispatch,1);
 const denied=mock(f,{pairDenied:true});await assert.rejects(runProtectedBaselineCapture(b,denied.runtime),/TWO_STEP_PREFLIGHT/);assert.equal(denied.stats().dispatch,0);
});

test("REAL signed baseline cannot be replayed in another run or attempt",async()=>{
 const f=fixture(),b=baseline(f),m=mock(f,{dedicatedLogin:true,restrictedLogin:true});
 const manifest={...b.manifest.body,execution:"REAL" as const};
 const approval={...b.approval.body,execution:"REAL" as const,operatorSession:"vq_oddsmaker_shadow_operator",observerSession:"vq_oddsmaker_shadow_observer",runtimeRunId:"123:1",manifestHash:sha(baselineManifestBytes(manifest))};
 const signed={approval:{body:approval,signature:sign(null,baselineApprovalBytes(approval),key1.privateKey).toString("base64")},manifest:{body:manifest,signature:sign(null,baselineManifestBytes(manifest),key2.privateKey).toString("base64")},normalizedObservationBytes:b.normalizedObservationBytes};
 await assert.rejects(runProtectedBaselineCapture(signed,{...m.runtime,mode:"APPROVED_REAL",executionId:"124:1"}),/BASELINE_SCOPE/);
 await assert.rejects(runProtectedBaselineCapture(signed,{...m.runtime,mode:"APPROVED_REAL",executionId:"123:2"}),/BASELINE_SCOPE/);
 assert.equal(m.stats().dispatch,0);assert.equal(m.stats().secretReads,0);
});

test("REAL policy with fake broker: no raw secret in loader, exact committed witness before broker, no default fetch",async()=>{
 const f=fixture(),b=baseline(f),m=mock(f,{dedicatedLogin:true,restrictedLogin:true});
 const code="a".repeat(40),artifact="b".repeat(64),manifest={...b.manifest.body,execution:"REAL" as const};
 const approval={...b.approval.body,execution:"REAL" as const,operatorSession:"vq_oddsmaker_shadow_operator",observerSession:"vq_oddsmaker_shadow_observer",runtimeRunId:"123:1",reviewedCodeSha:code,runtimeArtifactSha:artifact,manifestHash:sha(baselineManifestBytes(manifest))};
 const signed={approval:{body:approval,signature:sign(null,baselineApprovalBytes(approval),key1.privateKey).toString("base64")},manifest:{body:manifest,signature:sign(null,baselineManifestBytes(manifest),key2.privateKey).toString("base64")},normalizedObservationBytes:b.normalizedObservationBytes};
 let brokerCalls=0,loaderCalls=0;
 const broker={async dispatchAuthorized(req:BrokerDispatchRequest){
  // This synthetic independent broker insists on committed witness before its fake dispatch.
  if(!m.committed.includes("reserve"))throw Error("BROKER_RESERVATION_NOT_COMMITTED");
  assert.equal(req.approval.body.approvalId,approval.approvalId);assert.equal(req.approval.body.reviewedCodeSha,code);assert.equal(req.approval.body.runtimeArtifactSha,artifact);
  assert.equal(req.stage,"BASELINE");assert.equal(req.credits,1);assert.equal(req.ordinal,0);assert.equal(req.method,"GET");assert.equal(req.redirect,"error");assert.equal(req.retry,0);assert(!new URL(req.redactedUrl).searchParams.has("apiKey"));
  brokerCalls++;const c=manifest.material;
  const raw=JSON.stringify({id:c.providerEventId,sport_key:"basketball_nba",home_team:c.home,away_team:c.away,commence_time:c.sourceStartsAt,bookmakers:[{key:c.sourceBook,markets:[{key:"player_points_alternate",last_update:now,outcomes:[{name:"Over",description:c.athleteName,point:11.5,price:-175}]}]}]});
  const response=new Response(raw,{headers:{"x-requests-last":"1","x-requests-used":"1","x-requests-remaining":"99"}});
  Object.defineProperty(response,"url",{value:req.redactedUrl});return response;
 }};
 const {resolveSecret:_,fetchOnce:__,...rest}=m.runtime;
 const runtime={...rest,mode:"APPROVED_REAL" as const,executionId:"123:1",reviewedCodeSha:code,runtimeArtifactSha:artifact,broker};
 const fakeEnv:Record<string,string|undefined>={};
 const loader=async()=>{loaderCalls++;assert.equal(fakeEnv.ODDS_API_REVIEWER_SECRET,undefined);return {baseline:signed,runtime,async awaitRecheck(){return null;}};};
 // Reject secret-bearing loader before import/invocation, and mock direct broker attack.
 await assert.rejects(loadBrokerOnlyRuntime({ODDS_API_REVIEWER_SECRET:"must-never-enter-loader"},loader),/PROVIDER_SECRET_FORBIDDEN/);assert.equal(loaderCalls,0);
 await assert.rejects(broker.dispatchAuthorized({} as BrokerDispatchRequest),/NOT_COMMITTED/);assert.equal(brokerCalls,0);
 const input=await loadBrokerOnlyRuntime(fakeEnv,loader);assert.equal(loaderCalls,1);
 await assert.rejects(runProtectedBaselineCapture(signed,{...runtime,reviewedCodeSha:"c".repeat(40)}),/BASELINE_SCOPE/);assert.equal(brokerCalls,0);
 const result=await runProtectedBaselineCapture(input.baseline,input.runtime);
 assert.equal(result.baselineOutcome,"BASELINE_CAPTURED");assert.equal(result.publisherPermit,false);assert.equal(result.outboundRequests,1);assert.equal(brokerCalls,1);
 assert.equal(m.stats().secretReads,0);assert.equal(m.stats().dispatch,0);
 const noBroker={...runtime,broker:undefined};
 await assert.rejects(runProtectedBaselineCapture(signed,noBroker),/BASELINE_SCOPE/);
 const workflow=readFileSync(new URL("../.github/workflows/oddsmaker-protected-two-step.yml",import.meta.url),"utf8");
 assert(!workflow.includes("secrets.ODDS_API_REVIEWER_SECRET"));assert(workflow.includes("ref: ${{ github.sha }}"));assert(workflow.includes('test "$APPROVED_SHA" = "$GITHUB_SHA"'));
});

test("independent scoped broker validates both signed stages and only spends after its own committed witness; encrypted readback and duplicate denial",async()=>{
 const f=fixture(),b=baseline(f),m=mock(f,{dedicatedLogin:true,restrictedLogin:true}),code="a".repeat(40),artifact="b".repeat(64);
 const bm={...b.manifest.body,execution:"REAL" as const};
 const ba={...b.approval.body,execution:"REAL" as const,operatorSession:"vq_oddsmaker_shadow_operator",observerSession:"vq_oddsmaker_shadow_observer",runtimeRunId:"123:1",reviewedCodeSha:code,runtimeArtifactSha:artifact,manifestHash:sha(baselineManifestBytes(bm))};
 const signedB={approval:{body:ba,signature:sign(null,baselineApprovalBytes(ba),key1.privateKey).toString("base64")},manifest:{body:bm,signature:sign(null,baselineManifestBytes(bm),key2.privateKey).toString("base64")}};
 const plan=baselineScope(bm),signal=new AbortController().signal;
 const request:BrokerDispatchRequest={...signedB,pilotId:ba.pilotId,stage:"BASELINE",sourceHash:bm.normalizedObservationHash,claimId:randomUUID(),credits:1,ordinal:0,plan,redactedUrl:plan[0].url,method:"GET",redirect:"error",retry:0,signal};
 const db=new DatabaseSync(":memory:"),key=Buffer.alloc(32,42);let secretReads=0,network=0,clockNow=now,late=false,fail=false;
 const c=bm.material;
 const original=JSON.stringify({id:c.providerEventId,sport_key:"basketball_nba",home_team:c.home,away_team:c.away,commence_time:c.sourceStartsAt,bookmakers:[{key:c.sourceBook,markets:[{key:"player_points_alternate",last_update:now,outcomes:[{name:"Over",description:c.athleteName,point:11.5,price:-175}]}]}]});
 const boundary={mode:"OFFLINE_SYNTHETIC" as const,observer:m.runtime.observer,pins:{owner:m.runtime.owner,independent:m.runtime.independent,codeSha:code,artifactSha:artifact,runId:"123:1",environmentId:ba.environmentId,pilotId:ba.pilotId,policyVersion:ba.policyVersion},ledger:db,encryptionKey:key,clock:()=>clockNow,
 async resolveSecret(){secretReads++;if(late)clockNow=expires;return "fake-unique-broker-secret";},
 async fetchOnce(url:string,init:RequestInit){network++;assert.equal(new URL(url).searchParams.get("apiKey"),"fake-unique-broker-secret");assert.equal(init.redirect,"error");if(fail)throw Error(url);
 const r=new Response(original,{headers:{"x-requests-last":"1","x-requests-used":"10","x-requests-remaining":"90","x-debug-private":"fake-unique-broker-secret"}});Object.defineProperty(r,"url",{value:url});return r;}};
 assert.throws(()=>createScopedBroker({...boundary,mode:"BROKER_PROTECTED"}),/DURABLE_STORAGE_REQUIRED/);
 const broker=createScopedBroker(boundary);
 await assert.rejects(broker.dispatchAuthorized(request),/COMMITTED_SCOPE/);assert.equal(secretReads,0);
 m.committed.push("reserve");
 await assert.rejects(broker.dispatchAuthorized({...request,redactedUrl:"https://example.com"}),/SIGNED_SCOPE/);
 await assert.rejects(broker.dispatchAuthorized({...request,approval:{...request.approval,body:{...ba,reviewedCodeSha:"c".repeat(40)}}}),/REQUEST_SCOPE/);
 await assert.rejects(broker.dispatchAuthorized({...request,manifest:{...request.manifest,signature:"x".repeat(88)}}),/SIGNATURE/);
 assert.equal(secretReads,0);
 const bridge=brokerBridgeClient(brokerBridgeHandler(broker));
 const first=await bridge.dispatchAuthorized(request);assert.equal(first.url,request.redactedUrl);assert.equal(first.headers.get("x-debug-private"),null);assert.equal(await first.text(),original);assert.equal(network,1);
 const saved=readBrokerReceipt(db,key,ba.pilotId,"BASELINE");assert.equal(saved.raw.toString(),original);
 const row=db.prepare("SELECT ciphertext FROM broker_receipt").get() as {ciphertext:Uint8Array};assert(!Buffer.from(row.ciphertext).includes(saved.raw));assert.throws(()=>readBrokerReceipt(db,Buffer.alloc(32,43),ba.pilotId,"BASELINE"));
 assert.throws(()=>db.exec("DELETE FROM broker_dispatch"),/IMMUTABLE/);
 const restarted=createScopedBroker(boundary);await assert.rejects(restarted.dispatchAuthorized(request),/ALREADY_CONSUMED/);assert.equal(secretReads,1);
 const material={...f.input.manifest.body.material,originalReceiptHash:saved.hash},rm={...f.input.manifest.body,execution:"REAL" as const,material};
 const ra={...f.input.approval.body,execution:"REAL" as const,pilotId:ba.pilotId,environmentId:ba.environmentId,approvalId:randomUUID(),operatorSession:ba.operatorSession,observerSession:ba.observerSession,runtimeRunId:ba.runtimeRunId,reviewedCodeSha:code,runtimeArtifactSha:artifact,manifestHash:sha(manifestBytes(rm)),scopeHash:protectedScopeHash(material)};
 const rp=boundShadowPlan([[material]]);
 const second:BrokerDispatchRequest={...request,approval:{body:ra,signature:sign(null,approvalBytes(ra),key1.privateKey).toString("base64")},manifest:{body:rm,signature:sign(null,manifestBytes(rm),key2.privateKey).toString("base64")},stage:"RECHECK",sourceHash:saved.hash,claimId:randomUUID(),plan:rp,redactedUrl:rp[0].url};
 const wrongCustody={...boundary,ledger:new DatabaseSync(":memory:")};await assert.rejects(createScopedBroker(wrongCustody).dispatchAuthorized(second),/RECEIPT_MISSING/);assert.equal(network,1);
 const out=await brokerBridgeClient(brokerBridgeHandler(restarted)).dispatchAuthorized(second);assert.equal(await out.text(),original);assert.equal(network,2);assert.equal(secretReads,2);
 // Same raw bytes are not interchangeable between authenticated stages: simulate
 // a storage owner copying whole encrypted baseline row to the recheck key.
 const transplant=new DatabaseSync(":memory:");initializeBrokerLedger(transplant);
 const dispatch=db.prepare("SELECT * FROM broker_dispatch WHERE stage='RECHECK'").get() as {pilot:string;stage:string;approval:string;claim:string;proof_hash:string};
 transplant.prepare("INSERT INTO broker_dispatch VALUES (?,?,?,?,?)").run(dispatch.pilot,dispatch.stage,dispatch.approval,dispatch.claim,dispatch.proof_hash);
 const sealed=db.prepare("SELECT * FROM broker_receipt WHERE stage='BASELINE'").get() as {raw_hash:string;iv:Uint8Array;tag:Uint8Array;ciphertext:Uint8Array;aad:string};
 transplant.prepare("INSERT INTO broker_receipt VALUES (?,?,?,?,?,?,?)").run(dispatch.pilot,"RECHECK",sealed.raw_hash,sealed.iv,sealed.tag,sealed.ciphertext,sealed.aad);
 assert.throws(()=>readBrokerReceipt(transplant,key,dispatch.pilot,"RECHECK"),/RECEIPT_BINDING/);transplant.close();
 await assert.rejects(restarted.dispatchAuthorized({...second,claimId:randomUUID()}),/ALREADY_CONSUMED/);assert.equal(network,2);
 // Admission is irreversible even when the resolver expires or network errors.
 const lateDb=new DatabaseSync(":memory:");late=true;const lateBroker=createScopedBroker({...boundary,ledger:lateDb});
 await assert.rejects(lateBroker.dispatchAuthorized(request),/HELD_NO_RETRY/);assert.equal(network,2);late=false;clockNow=now;
 await assert.rejects(lateBroker.dispatchAuthorized(request),/ALREADY_CONSUMED/);
 const failDb=new DatabaseSync(":memory:");fail=true;const bad=createScopedBroker({...boundary,ledger:failDb});
 await assert.rejects(bad.dispatchAuthorized(request),e=>e instanceof Error&&e.message==="BROKER_DISPATCH_HELD_NO_RETRY");assert.equal(network,3);
 await assert.rejects(bad.dispatchAuthorized(request),/ALREADY_CONSUMED/);assert.equal(network,3);
 // Broker checks retained original itself, not just the SQL matched flag.
 const badBaseline=new DatabaseSync(":memory:"),badRaw=original.replace("-175","-180");
 const invalidBroker=createScopedBroker({...boundary,ledger:badBaseline,async fetchOnce(url:string){const r=new Response(badRaw,{headers:{"x-requests-last":"1","x-requests-used":"10","x-requests-remaining":"90"}});Object.defineProperty(r,"url",{value:url});return r;}});
 await invalidBroker.dispatchAuthorized(request);
 const badMaterial={...material,originalReceiptHash:sha(badRaw)},badManifest={...rm,material:badMaterial},badApproval={...ra,approvalId:randomUUID(),manifestHash:sha(manifestBytes(badManifest)),scopeHash:protectedScopeHash(badMaterial)};
 const badPlan=boundShadowPlan([[badMaterial]]);
 await assert.rejects(invalidBroker.dispatchAuthorized({...second,approval:{body:badApproval,signature:sign(null,approvalBytes(badApproval),key1.privateKey).toString("base64")},manifest:{body:badManifest,signature:sign(null,manifestBytes(badManifest),key2.privateKey).toString("base64")},sourceHash:sha(badRaw),plan:badPlan}),/BASELINE_INELIGIBLE/);
 const echoDb=new DatabaseSync(":memory:"),echoBroker=createScopedBroker({...boundary,ledger:echoDb,async fetchOnce(url:string){const r=new Response("fake-unique-broker-secret",{headers:{"x-requests-last":"1"}});Object.defineProperty(r,"url",{value:url});return r;}});
 await assert.rejects(echoBroker.dispatchAuthorized(request),/HELD_NO_RETRY/);assert.throws(()=>readBrokerReceipt(echoDb,key,ba.pilotId,"BASELINE"),/RECEIPT_MISSING/);
 const hold=echoDb.prepare("SELECT * FROM broker_hold").get();assert(!JSON.stringify(hold).includes("fake-unique-broker-secret"));assert(JSON.stringify(hold).includes("SECRET_ECHO"));
 db.close();lateDb.close();failDb.close();wrongCustody.ledger.close();badBaseline.close();echoDb.close();
});

test("broker ledger persists consumed stage through closed and reopened database",()=>{
 const dir=mkdtempSync(join(tmpdir(),"oddsmaker-broker-test-")),path=join(dir,"ledger.sqlite");
 try{
  let db=new DatabaseSync(path);initializeBrokerLedger(db);
  db.prepare("INSERT INTO broker_dispatch VALUES (?,?,?,?,?)").run("pilot","BASELINE","approval","claim","proof");
  db.close();db=new DatabaseSync(path);initializeBrokerLedger(db);
  assert.throws(()=>db.prepare("INSERT INTO broker_dispatch VALUES (?,?,?,?,?)").run("pilot","BASELINE","another-approval","another-claim","proof"),/UNIQUE/);
  assert.throws(()=>db.prepare("INSERT INTO broker_dispatch VALUES (?,?,?,?,?)").run("different-pilot","BASELINE","approval","another-claim","proof"),/UNIQUE/);
  assert.throws(()=>db.exec("DELETE FROM broker_dispatch"),/IMMUTABLE/);db.close();
 }finally{rmSync(dir,{recursive:true,force:true});}
});

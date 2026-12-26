import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { fingerprint, receiptBytes, type Receipt } from "../src/lib/oddsmaker-receipt.ts";
import { nflReviewPick, planNflPublication, batchAuthorizationBytes, NflPublicationRehearsal,
 type Input, type Snapshot, type ReviewContext, type BatchAuthorization } from "../src/lib/oddsmaker-nfl-rehearsal.ts";
const {privateKey,publicKey}=generateKeyPairSync("ed25519");
const ctx:ReviewContext={enabled:true,publisherId:"fixture-publisher",now:"2026-12-26T17:00:00Z",maxQuoteAgeMs:900000,
 maxReceiptAgeMs:900000,maxAvailabilityAgeMs:900000,maxEvidenceAgeMs:900000,
 reviewerKeys:new Map([["fixture-key",{reviewerId:"independent-reviewer",publicKey}]])};
const snapshot=(name:string,subject:string,game:string):Snapshot=>({fixtureId:game,subjectId:subject,playerName:name,
 matchup:"Synthetic @ Fixture",market:"rushing_yards",marketLabel:"Full game · 50+ rushing yards",line:"50",providerLine:49.5,side:"at_least",period:"full",
 observationId:"observation-"+subject,observationFingerprint:"a".repeat(64),book:"FanDuel",americanOdds:-170,
 quoteObservedAt:"2026-12-26T16:50:00Z",startsAt:"2026-12-26T18:00:00Z",availabilityVerifiedAt:"2026-12-26T16:52:00Z",availabilityConfirmed:true});
const candidate=(s:Snapshot)=>({research:true,name:s.playerName,market:s.marketLabel,matchup:"Synthetic @ Fixture",game_id:s.fixtureId,
 book:s.book,odds:s.americanOdds,quote:"FanDuel -170",quote_observed_at:s.quoteObservedAt,copy_text:s.playerName+" 50+ rushing yards",
 gambly_url:"https://example.test/",why:"Synthetic candidate",risk:"Synthetic countercase",analysis_kind:"RESEARCH_BOARD",
 pick_of_day:false,fun_play:false,sources:[{url:"https://example.test/source",label:"fixture"}],
 research_evidence:{cleared:5,sample:5,median:60,position:"RB"}});
function release():Extract<Input,{kind:"candidate_releases"}>{
 const sources=[snapshot("Fixture A","athlete-a","fixture-a"),snapshot("Fixture B","athlete-b","fixture-b"),snapshot("Fixture C","athlete-c","fixture-c")];
 const rows=sources.map(candidate);
 return {kind:"candidate_releases",release:{stage_id:"stage-fixture",title:"Three synthetic candidates",
 expires_at:"2026-12-26T18:00:00Z",publication_key:"fixture-publication",candidates:rows},
 subsetTitle:"One independently supported; two withheld",reviewerAvailable:true,
 legs:rows.map((row,i)=>({row,original:sources[i],latest:{...sources[i]}}))};
}
function signLeg(input:Input,i:number,verdict:Receipt["verdict"]="SUPPORT",id="receipt-"+i):Receipt{
 const body:Omit<Receipt,"signature">={receiptId:id,fingerprint:fingerprint(nflReviewPick(input,i)),reviewerId:"independent-reviewer",keyId:"fixture-key",
 verdict,reasoning:"Synthetic independent evaluation only",evidence:[
 {role:"MARKET",url:"https://example.test/market",retrievedAt:"2026-12-26T16:53:00Z",sha256:"a".repeat(64)},
 {role:"AVAILABILITY",url:"https://example.test/availability",retrievedAt:"2026-12-26T16:53:00Z",sha256:"b".repeat(64)},
 {role:"MATCHUP",url:"https://example.test/matchup",retrievedAt:"2026-12-26T16:53:00Z",sha256:"c".repeat(64)}],
 reviewedAt:"2026-12-26T16:55:00Z",expiresAt:"2026-12-26T17:05:00Z"};
 return {...body,signature:sign(null,receiptBytes(body),privateKey).toString("base64")};
}
function authorize(input:Input,id="batch-review"):BatchAuthorization{
 const p=planNflPublication(input,ctx);
 assert.equal(p.state,"READY");
 const body:Omit<BatchAuthorization,"signature">={id,manifest:p.manifest,reviewerId:"independent-reviewer",keyId:"fixture-key",
 reviewedAt:"2026-12-26T16:56:00Z",expiresAt:"2026-12-26T17:04:00Z"};
 return {...body,signature:sign(null,batchAuthorizationBytes(body),privateKey).toString("base64")};
}
function mixed(){const r=release();r.legs[0].receipt=signLeg(r,0);r.legs[1].receipt=signLeg(r,1,"HOLD");r.legs[2].receipt=signLeg(r,2,"CHALLENGE");return r;}
test("mixed exact per-leg verdict inventory: no unsigned subset; separately signed subset publishes one and no withheld legs",()=>{
 const r=mixed(),p=planNflPublication(r,ctx),s=new NflPublicationRehearsal();
 assert.deepEqual(p.counts,{input:3,reviewed:3,support:1,challenge:1,hold:1,invalid:0,duplicate:0,pending:0});
 assert.equal(p.state,"READY");assert.deepEqual(p.output?.candidates,[r.release.candidates[0]]);
 assert.equal(p.output?.title,r.subsetTitle);
 assert.equal(s.dispatch(r,ctx).status,"BATCH_AUTHORIZATION_REQUIRED");
 assert.equal(s.dispatch(r,ctx,authorize(r)).newPublished,1);
 const audit=s.audit(p.key)!;assert.equal(JSON.parse(audit.inventory).length,3);assert.equal(JSON.parse(audit.reviewReceipts).length,3);
 assert.equal(JSON.parse(audit.reviewReceipts)[0].signedBytes,receiptBytes(r.legs[0].receipt!).toString("base64"));
 assert.deepEqual(s.counts(),{rows:1,reviewedReceiptIds:3,consumedReceiptIds:1,outbox:1,writerAttempts:1});
 // An exact authorized retry accounts a replay, not another new publication or push.
 const retry=s.dispatch(r,ctx,authorize(r));assert.equal(retry.status,"EXACT_REPLAY");assert.equal(retry.newPublished,0);assert.equal(retry.replayed,1);
 assert.deepEqual(s.counts(),{rows:1,reviewedReceiptIds:3,consumedReceiptIds:1,outbox:1,writerAttempts:1});
});
test("all-HOLD or CHALLENGE distinct from reviewer unavailable and stale/incomplete; no writes",()=>{
 const r=release(),s=new NflPublicationRehearsal();
 r.legs.forEach((l,i)=>l.receipt=signLeg(r,i,i===1?"CHALLENGE":"HOLD"));
 assert.equal(s.dispatch(r,ctx).status,"ALL_HELD");
 assert.equal(s.dispatch({...r,reviewerAvailable:false},ctx).status,"INFRASTRUCTURE_HOLD");
 const unavailable=planNflPublication({...r,reviewerAvailable:false},ctx);
 assert.equal(unavailable.counts.pending,3);
 r.legs[0].receipt=undefined;assert.equal(s.dispatch(r,ctx).status,"INFRASTRUCTURE_HOLD");
 const e=mixed();e.legs[0].latest={...e.legs[0].original,americanOdds:-200};
 assert.notEqual(s.dispatch(e,ctx).status,"MOCK_PUBLISHED");assert.equal(s.counts().writerAttempts,0);
 assert.deepEqual(s.counts(),{rows:0,reviewedReceiptIds:3,consumedReceiptIds:0,outbox:0,writerAttempts:0});
});
test("exact duplicate appears in inventory, never silently added; signed subset and duplicate counters",()=>{
 const r=mixed();
 r.release.candidates.push(r.release.candidates[0]);r.legs.push({...r.legs[0]});
 const p=planNflPublication(r,ctx);
 assert.deepEqual(p.counts,{input:4,reviewed:3,support:1,challenge:1,hold:1,invalid:0,duplicate:1,pending:0});
 const s=new NflPublicationRehearsal();assert.equal(s.dispatch(r,ctx,authorize(r)).newPublished,1);
 assert.equal(s.counts().rows,1);assert.equal(s.counts().outbox,1);
 // Same business identity with changed rationale is a conflict, not a harmless duplicate.
 const x=mixed(), changed={...x.release.candidates[0],why:"changed"};
 x.release.candidates.push(changed);x.legs.push({...x.legs[0],row:changed});
 assert.equal(planNflPublication(x,ctx).counts.invalid,1);
 assert.equal(new NflPublicationRehearsal().dispatch(x,ctx).status,"INFRASTRUCTURE_HOLD");
});
test("subset metadata, receipt tamper and distinct receipts reusing business identity do not silently publish",()=>{
 const r=mixed(),a=authorize(r),s=new NflPublicationRehearsal();
 assert.equal(s.dispatch({...r,subsetTitle:"Different subset title"},ctx,a).status,"BATCH_AUTHORIZATION_REQUIRED");
 assert.equal(s.dispatch({...r,subsetTitle:undefined},ctx).status,"INFRASTRUCTURE_HOLD");
 r.legs[0].receipt={...r.legs[0].receipt!,verdict:"HOLD"};
 assert.equal(s.dispatch(r,ctx,a).status,"INFRASTRUCTURE_HOLD");
 const x=mixed();x.legs[1].receipt=signLeg(x,1,"HOLD",x.legs[0].receipt!.receiptId);
 assert.equal(s.dispatch(x,ctx,authorize(x)).status,"RECEIPT_OR_SELECTION_REUSED");
 assert.equal(s.counts().writerAttempts,0);
});
test("writer failure rolls back review consumption and outbox; same review can retry exactly once",()=>{
 const r=mixed(),s=new NflPublicationRehearsal(),a=authorize(r);
 assert.equal(s.dispatch(r,ctx,a,{failWriter:true}).status,"WRITER_FAILED");
 assert.deepEqual(s.counts(),{rows:0,reviewedReceiptIds:3,consumedReceiptIds:0,outbox:0,writerAttempts:1});
 assert.equal(s.dispatch(r,ctx,a).newPublished,1);
 assert.deepEqual(s.counts(),{rows:1,reviewedReceiptIds:3,consumedReceiptIds:1,outbox:1,writerAttempts:2});
});
function official():Extract<Input,{kind:"official_picks"}>{
 const s:Snapshot={...snapshot("Fixture A","athlete-a","fixture-a"),line:"49.5",side:"over",
 marketLabel:"Full game · Over 49.5 rushing yards",finalRuleIds:["fixture-rule"],selectionGate:{player_name:"Fixture A",market:"Full game · Over 49.5 rushing yards",
 threshold:49.5,direction:"over",phase:"pregame",quote_observed_at:"2026-12-26T16:50:00Z",copy_text:"Fixture A over 49.5 rushing yards",model_probability:0.7}};
 const row={game_id:s.fixtureId,stage_id:"official-fixture-stage",analysis_id:"fixture-analysis",
 market:"Player Prop",selection:"Fixture A over 49.5 rushing yards",recommended_line:49.5,direction:"over",odds:-170,
 book:s.book,model_probability:70,edge:3,rule_ids:["fixture-rule"],known_at_publication:{analysis:{selection_gate:s.selectionGate!}}};
 const i:Extract<Input,{kind:"official_picks"}>={kind:"official_picks",official:row,reviewerAvailable:true,legs:[{row,original:s,latest:{...s}}]};
 i.legs[0].receipt=signLeg(i,0,"SUPPORT","official-receipt");return i;
}
test("official full-row and analysis receipt: derived unreviewed extras abort before mock commit",()=>{
 const i=official(),s=new NflPublicationRehearsal(),a=authorize(i,"official-batch");
 assert.equal(s.dispatch(i,ctx,a,{derivedEdgeExtras:[{selection:"Unreviewed target"}]}).status,"DERIVED_EDGE_GUARD_BLOCKED");
 assert.deepEqual(s.counts(),{rows:0,reviewedReceiptIds:1,consumedReceiptIds:0,outbox:0,writerAttempts:1});
 assert.equal(s.dispatch(i,ctx,a).newPublished,1);
 assert.deepEqual(s.counts(),{rows:1,reviewedReceiptIds:1,consumedReceiptIds:1,outbox:2,writerAttempts:2});
 assert.equal(s.dispatch(i,ctx,a).status,"EXACT_REPLAY");
 const changed=official();changed.official={...changed.official,why_like:"different"};changed.legs[0].row=changed.official;
 changed.legs[0].receipt=signLeg(changed,0,"SUPPORT","official-new-receipt");
 assert.equal(s.dispatch(changed,ctx,authorize(changed,"new-batch")).status,"ORIGINAL_ALREADY_PUBLISHED");
 assert.equal(s.counts().outbox,2);
});
test("official and research duplicate the same authoritative logical selection; don't republish across paths",()=>{
 const s=new NflPublicationRehearsal(),r=mixed(),o=official();
 assert.equal(s.dispatch(r,ctx,authorize(r)).newPublished,1);
 assert.equal(s.dispatch(o,ctx,authorize(o,"official-batch")).status,"RECEIPT_OR_SELECTION_REUSED");
 assert.equal(s.counts().rows,1);
});
test("parlay/sleeper, special or unpriced candidates are unsupported; never silently split an existing bundle",()=>{
 const x=mixed();const row={...x.release.candidates[0],parlay:true};
 x.release.candidates[0]=row;x.legs[0].row=row;
 const s=new NflPublicationRehearsal();assert.equal(s.dispatch(x,ctx).status,"UNSUPPORTED");assert.equal(s.counts().writerAttempts,0);
});

test("all-HOLD and infrastructure outcomes leave immutable review ledger, no consumed receipts or outbox; fresh review IDs may resume",()=>{
 const r=release(),s=new NflPublicationRehearsal();
 const unavailable={...r,reviewerAvailable:false};
 assert.equal(s.dispatch(unavailable,ctx).status,"INFRASTRUCTURE_HOLD");
 assert.equal(s.reviewOutcomes().length,1);
 assert.equal(JSON.parse(s.reviewOutcomes()[0].inventory).length,3);
 assert.equal(JSON.parse(s.reviewOutcomes()[0].reviewReceipts).length,0);
 r.legs.forEach((l,i)=>l.receipt=signLeg(r,i,"HOLD"));
 assert.equal(s.dispatch(r,ctx).status,"ALL_HELD");
 const held=s.reviewOutcomes()[1];
 assert.ok(Object.isFrozen(held));
 assert.equal(JSON.parse(held.inventory).length,3);
 assert.equal(JSON.parse(held.reviewReceipts).length,3);
 assert.equal(JSON.parse(held.reviewReceipts)[0].signedBytes,receiptBytes(r.legs[0].receipt!).toString("base64"));
 assert.deepEqual(s.counts(),{rows:0,reviewedReceiptIds:3,consumedReceiptIds:0,outbox:0,writerAttempts:0});
 assert.equal(s.dispatch(r,ctx).status,"ALL_HELD");assert.equal(s.reviewOutcomes().length,2);
 // A valid re-sign with a reused receipt ID cannot rewrite the prior HOLD.
 r.legs[0].receipt=signLeg(r,0,"SUPPORT");
 assert.equal(s.dispatch(r,ctx).status,"RECEIPT_OR_SELECTION_REUSED");
 assert.equal(s.counts().writerAttempts,0);
 // Fresh independent identities may review the same still-current original; old HOLD bytes remain.
 r.legs.forEach((l,i)=>l.receipt=signLeg(r,i,i===0?"SUPPORT":"HOLD","fresh-"+i));
 assert.equal(s.dispatch(r,ctx,authorize(r,"fresh-batch")).newPublished,1);
 assert.equal(s.reviewOutcomes()[1].reviewReceipts,held.reviewReceipts);
 assert.deepEqual(s.counts(),{rows:1,reviewedReceiptIds:6,consumedReceiptIds:1,outbox:1,writerAttempts:1});
});
test("inconsistent displayed quote/copy or final official rule IDs cannot enter signed candidate scope",()=>{
 for(const [field,value] of [["copy_text","Different threshold"],["quote","FanDuel +200"],["matchup","Wrong matchup"]] as const){
  const r=mixed(),bad={...r.release.candidates[0],[field]:value};r.release.candidates[0]=bad;r.legs[0].row=bad;
  assert.throws(()=>nflReviewPick(r,0));assert.equal(new NflPublicationRehearsal().dispatch(r,ctx).status,"UNSUPPORTED");
 }
 const x=official();x.official={...x.official,rule_ids:["wrong-rule"]};x.legs[0].row=x.official;
 assert.throws(()=>nflReviewPick(x,0));assert.equal(new NflPublicationRehearsal().dispatch(x,ctx).status,"UNSUPPORTED");
});

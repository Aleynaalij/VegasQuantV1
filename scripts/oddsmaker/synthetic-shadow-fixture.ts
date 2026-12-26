import {readFile} from "node:fs/promises";
import {generateKeyPairSync,sign,randomUUID} from "node:crypto";
import {candidate,type BoardLeg,type BoardGame} from "../research-board/select.ts";
import {dispatchResearchBoardRelease,FixtureDraftStore,reviewShadowBatch,type ResearchRelease,type EvidenceAdapter} from "./producer-worker.ts";
import {fingerprint,receiptBytes,type Receipt} from "../../src/lib/oddsmaker-receipt.ts";
import {nflReviewPick,type Input,type Snapshot} from "../../src/lib/oddsmaker-nfl-rehearsal.ts";
import {pendingDigest,sourceProofBytes,type Pending,type ReviewProof,type SourcePolicy} from "../../src/lib/oddsmaker-intake.ts";
import {prepareBoundProof} from "../../src/lib/oddsmaker-bound-intake.ts";
/** No network clients, real accounts, keys or publication methods. Exact source fixture only. */
export async function runSyntheticShadowFixture(path:string){
 const raw=JSON.parse(await readFile(path,"utf8")) as {fixtureOnly?:boolean;cases?:string[]};
 if(raw.fixtureOnly!==true||!Array.isArray(raw.cases)||raw.cases.length<1||raw.cases.length>12||
  raw.cases.some(x=>!["support","missing","timeout","mismatch"].includes(x)))throw Error("ODDSMAKER_SYNTHETIC_FIXTURE_REQUIRED");
 const {privateKey,publicKey}=generateKeyPairSync("ed25519"),store=new FixtureDraftStore();
 const registry=new Map([["fixture-key",{principal:"independent-fixture",key:publicKey,revoked:false}]]);
 const policy:SourcePolicy={version:"fixture-v1",maxAgeMs:{MARKET:900000,AVAILABILITY:900000,MATCHUP:86400000},maxReviewAgeMs:900000};
 const t=Date.now(),stamp=(ms:number)=>new Date(t+ms).toISOString();
 const sources=new Map<string,{snapshot:Snapshot;scenario:string}>();
 for(const scenario of raw.cases){
  const gameId=randomUUID(),player="Synthetic athlete",g:BoardGame={id:gameId,provider_id:"synthetic-fixture",away_team:"Fixture Away",home_team:"Fixture Home",away_abbreviation:"AWY",home_abbreviation:"HME",kickoff:stamp(3600000),season:2026,week:16,sport:"NFL"};
  const leg:BoardLeg={game:g,player,metric:"rushing_yards",threshold:50,market:"Full game · 50+ rushing yards",price:-170,observedAt:stamp(-60000),best:null,cleared:5,sample:5,median:70,position:"RB",edge:20};
  const row=candidate(leg),payload:ResearchRelease={stage_id:randomUUID(),title:"Synthetic Research Board",candidates:[row],expires_at:g.kickoff,publication_key:"synthetic:"+gameId};
  const snapshot:Snapshot={fixtureId:gameId,subjectId:"synthetic-subject",playerName:player,matchup:row.matchup,market:"rushing_yards",marketLabel:row.market,observationId:"synthetic:"+randomUUID(),observationFingerprint:"a".repeat(64),book:"FanDuel",americanOdds:-170,line:"50",providerLine:49.5,side:"at_least",period:"full",quoteObservedAt:stamp(-60000),startsAt:g.kickoff,availabilityVerifiedAt:stamp(-50000),availabilityConfirmed:true};
  const routed=await dispatchResearchBoardRelease("SHADOW",payload,{fixtureOnly:true,scenario},()=>{throw Error("PUBLISHER_MUST_NOT_RUN")},store);
  sources.set(routed.draft.id,{snapshot,scenario});
 }
 const adapter:EvidenceAdapter=async(draft,signal)=>{
  const source=sources.get(draft.id);
  if(!source||source.scenario==="missing")return {status:"HOLD",reason:"MISSING_SOURCE"};
  if(source.scenario==="timeout")return new Promise(resolve=>signal.addEventListener("abort",()=>resolve({status:"HOLD",reason:"TIMEOUT"}),{once:true}));
  const release=JSON.parse(JSON.stringify(draft.payload)) as Extract<Input,{kind:"candidate_releases"}>["release"];
  const input:Extract<Input,{kind:"candidate_releases"}>={kind:"candidate_releases",release,legs:[{row:release.candidates[0],original:source.snapshot,latest:source.snapshot}],reviewerAvailable:true};
  const pick=nflReviewPick(input,0),pending:Pending={id:draft.id,kind:draft.kind,publisher:"fixture-producer",payload:JSON.parse(JSON.stringify(release)),picks:[pick],submittedAt:stamp(-45000)};
  const reviewedAt=stamp(-30000),expiresAt=stamp(200000),receiptBody:Omit<Receipt,"signature">={receiptId:randomUUID(),fingerprint:fingerprint(pick),reviewerId:"independent-fixture",keyId:"fixture-key",verdict:"SUPPORT",reasoning:"Synthetic fixture only",evidence:[
   {role:"MARKET",url:"https://example.test/market",retrievedAt:stamp(-40000),sha256:"a".repeat(64)},
   {role:"AVAILABILITY",url:"https://example.test/availability",retrievedAt:stamp(-40000),sha256:"b".repeat(64)},
   {role:"MATCHUP",url:"https://example.test/history",retrievedAt:stamp(-40000),sha256:"c".repeat(64)}],reviewedAt,expiresAt};
  const receipt={...receiptBody,signature:sign(null,receiptBytes(receiptBody),privateKey).toString("base64")};
  const proofBody:Omit<ReviewProof,"signature">={receiptId:receipt.receiptId,pendingHash:pendingDigest(pending),pickFingerprint:fingerprint(pick),reviewerId:"independent-fixture",keyId:"fixture-key",decision:"SUPPORT",reviewedAt,expiresAt,policyVersion:policy.version,evidence:receipt.evidence.map((e,i)=>({...e,sourceId:"synthetic-provider-"+i,recordId:"fixture-record-"+i,sourceObservedAt:stamp(i===0?-60000:i===1?-50000:-300000),upstreamReceiptSha256:String(i+1).repeat(64)}))};
  const proof={...proofBody,signature:sign(null,sourceProofBytes(proofBody),privateKey).toString("base64")};
  try{
   const evidence=prepareBoundProof(source.scenario==="mismatch"?{...pending,payload:{altered:true}}:pending,pick,receipt,proof,policy,new Date().toISOString(),registry);
   return {status:"VERIFIED_SUPPORT",evidence};
  }catch{return {status:"HOLD",reason:"INDEPENDENT_PROOF_REJECTED"}}
 };
 const result=await reviewShadowBatch(store,adapter,12,20);
 return {...result,synthetic_fixture:true,unresolved:(await store.unresolved(100)).length};
}

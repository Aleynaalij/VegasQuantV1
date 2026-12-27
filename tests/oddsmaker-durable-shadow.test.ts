import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateKeyPairSync, sign, createHash, randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { fingerprint, receiptBytes, type Receipt } from "../src/lib/oddsmaker-receipt.ts";
import { nflReviewPick, planNflPublication, batchAuthorizationBytes,type Input,type Snapshot,type ReviewContext,type BatchAuthorization } from "../src/lib/oddsmaker-nfl-rehearsal.ts";
import { durableResearchAdmission,DurableShadowReader,reviewDurableShadowBatch,prepareRawEnforcementProofs,captureNbaResearch,captureOfficialNfl,type ScopedSql,type DurableDraft } from "../scripts/oddsmaker/durable-store.ts";
import {dispatchResearchBoardRelease} from "../scripts/oddsmaker/producer-worker.ts";
import { serializeBoundPending,prepareBoundProof, } from "../src/lib/oddsmaker-bound-intake.ts";
import { pendingDigest,sourceProofBytes,type Pending,type ReviewProof,type SourcePolicy } from "../src/lib/oddsmaker-intake.ts";
import { attestationPick,prepareNbaResearchAttestation,type TrustedNbaSnapshot } from "../src/lib/oddsmaker-nba-attestation.ts";
import type { NbaResearchPayload } from "../src/lib/oddsmaker-nba-rehearsal.ts";
import {runProtectedTwoStep} from "../scripts/oddsmaker/protected-two-step.ts";
import { prepareNflDatabaseReview,type Source } from "../src/lib/oddsmaker-nfl-db-attestation.ts";
import {boundShadowPlan,type TrustedShadowMaterial} from "../scripts/oddsmaker/approved-shadow-pilot.ts";
import {runProtectedShadowFixture,manifestBytes,approvalBytes,protectedScopeHash,verifyProtectedDatabaseIdentity,baselineScope,baselineScopeHash,baselineManifestBytes,baselineApprovalBytes} from "../scripts/oddsmaker/protected-shadow-runner.ts";
type FixtureDb={query<T=Record<string,unknown>>(statement:string,params?:unknown[]):Promise<{rows:T[]}>;exec(statement:string):Promise<unknown>};
const gate=readFileSync(new URL("../scripts/operations/oddsmaker-nfl-gate.sql",import.meta.url),"utf8");
const {publicKey,privateKey}=generateKeyPairSync("ed25519");
const fp=createHash("sha256").update(publicKey.export({type:"spki",format:"der"})).digest("hex");
const schema=readFileSync(new URL("./sql/oddsmaker-actual-nfl-chain.sql",import.meta.url),"utf8");
const nbaGate=readFileSync(new URL("../scripts/operations/oddsmaker-nba-research-gate.sql",import.meta.url),"utf8");
const nbaExisting=readFileSync(new URL("../supabase/migrations/20261020020000_nba_research_board_quotes.sql",import.meta.url),"utf8");
const intakeSql=readFileSync(new URL("../scripts/operations/oddsmaker-private-intake.sql",import.meta.url),"utf8");
const linkSql=readFileSync(new URL("../scripts/operations/oddsmaker-bound-intake.sql",import.meta.url),"utf8");
const replaySql=readFileSync(new URL("../scripts/operations/oddsmaker-exact-request-replay.sql",import.meta.url),"utf8");
const rawSql=readFileSync(new URL("../scripts/operations/oddsmaker-raw-producer-inbox.sql",import.meta.url),"utf8");
const captureSql=readFileSync(new URL("../scripts/operations/oddsmaker-raw-writer-capture.sql",import.meta.url),"utf8");
const rawPendingSql=readFileSync(new URL("../scripts/operations/oddsmaker-raw-pending-link.sql",import.meta.url),"utf8");
async function fixture(db:FixtureDb,verdicts:Receipt["verdict"][],title="Synthetic mixed subset"){
 const now=Date.now(),stamp=(offset:number)=>new Date(now+offset).toISOString();
 const ctx:ReviewContext={enabled:true,publisherId:"publisher",now:stamp(0),maxQuoteAgeMs:900000,maxReceiptAgeMs:900000,maxAvailabilityAgeMs:900000,maxEvidenceAgeMs:900000,reviewerKeys:new Map([["key",{reviewerId:"reviewer",publicKey}]])};
 const sources:Source[]=[],snapshots:Snapshot[]=[];
 for(const v of verdicts){
  const game=randomUUID(),observation=randomUUID(),subject=randomUUID(),name="Synthetic "+subject.slice(0,5);
  const snapshot:Snapshot={fixtureId:game,subjectId:subject,playerName:name,matchup:"Synthetic @ Fixture",market:"rushing_yards",
   marketLabel:"Full game · 50+ rushing yards",line:"50",providerLine:49.5,side:"at_least",period:"full",observationId:observation,
   observationFingerprint:"a".repeat(64),book:"FanDuel",americanOdds:-170,quoteObservedAt:stamp(-60000),startsAt:stamp(3600000),availabilityVerifiedAt:stamp(-50000),availabilityConfirmed:true};
  snapshots.push(snapshot);
  await db.query("insert into public.games(id,sport,kickoff,kickoff_tbd,slug,home_team,away_team,home_abbreviation,away_abbreviation,slot) values($1,'NFL',$2,false,$3,'Fixture Home','Fixture Away','SEA','DEN','Sunday')",[game,snapshot.startsAt,game]);
  await db.query("insert into public.source_observations(id,game_id,kind,observed_at,recorded_at,fingerprint,payload,source,provider) values($1,$2,'odds',$3,$3,$4,$5,'https://example.test/quote','synthetic')",[observation,game,snapshot.quoteObservedAt,snapshot.observationFingerprint,JSON.stringify({book:"FanDuel",market:"player_rush_yds",provider_updated_at:snapshot.quoteObservedAt,outcomes:[{name:"Over",description:name,point:49.5,price:-170}]})]);
  const {rows}=await db.query<Source>("select to_jsonb(o) observation,to_jsonb(g) game from public.source_observations o join public.games g on g.id=o.game_id where o.id=$1",[observation]);
  sources.push(rows[0]);
 }
 const rows=snapshots.map(s=>({research:true,name:s.playerName,market:s.marketLabel,matchup:s.matchup,game_id:s.fixtureId,book:s.book,odds:s.americanOdds,quote:"FanDuel -170",quote_observed_at:s.quoteObservedAt,
 copy_text:s.playerName+" 50+ rushing yards",why:"Synthetic",risk:"Synthetic",analysis_kind:"RESEARCH_BOARD",pick_of_day:false,fun_play:false,sources:[],research_evidence:{cleared:5,sample:5}}));
 const stage=randomUUID();
 await db.query("insert into public.challenge_stages(id,game_id,challenge_id,stage_number,status) values($1,$2,$3,1,'ANALYSIS IN PROGRESS')",[stage,snapshots[0].fixtureId,stage]);
 await db.query("insert into public.challenges(id,current_stage,status,balance_cents) values($1,1,'ANALYSIS IN PROGRESS',2000)",[stage]);
 const input:Extract<Input,{kind:"candidate_releases"}>={kind:"candidate_releases",release:{stage_id:stage,title:verdicts.every(v=>v==="SUPPORT")?title:"Original synthetic bundle",expires_at:stamp(3600000),publication_key:randomUUID(),candidates:rows},subsetTitle:title,reviewerAvailable:true,legs:rows.map((row,i)=>({row,original:snapshots[i],latest:{...snapshots[i]}}))};
 verdicts.forEach((verdict,i)=>{
  const body:Omit<Receipt,"signature">={receiptId:randomUUID(),fingerprint:fingerprint(nflReviewPick(input,i)),reviewerId:"reviewer",keyId:"key",verdict,reasoning:"Synthetic independent review",evidence:[
   {role:"MARKET",url:"https://example.test/market",sha256:"a".repeat(64),retrievedAt:stamp(-40000)},
   {role:"AVAILABILITY",url:"https://example.test/availability",sha256:"b".repeat(64),retrievedAt:stamp(-40000)},
   {role:"MATCHUP",url:"https://example.test/matchup",sha256:"c".repeat(64),retrievedAt:stamp(-40000)}],reviewedAt:stamp(-30000),expiresAt:stamp(300000)};
  input.legs[i].receipt={...body,signature:sign(null,receiptBytes(body),privateKey).toString("base64")};
 });
 const plan=planNflPublication(input,ctx);
 const body:Omit<BatchAuthorization,"signature">={id:randomUUID(),manifest:plan.manifest,reviewerId:"reviewer",keyId:"key",reviewedAt:stamp(-20000),expiresAt:stamp(240000)};
 const auth={...body,signature:sign(null,batchAuthorizationBytes(body),privateKey).toString("base64")};
 const prepared=prepareNflDatabaseReview(input,ctx,randomUUID(),sources,plan.state==="READY"?auth:undefined);
 return {input,prepared};
}
async function register(db:FixtureDb,p:unknown){
 await db.exec("set role vq_oddsmaker_nfl_verifier");
 try{await db.query("select private.oddsmaker_nfl_register($1)",[JSON.stringify(p)]);}finally{await db.exec("reset role");}
}
async function insert(db:FixtureDb,p:unknown,suffix=""){
 await db.query("insert into public.candidate_releases(stage_id,title,candidates,expires_at,publication_key) select stage_id,title,candidates,expires_at,publication_key from jsonb_populate_record(null::public.candidate_releases,$1) "+suffix,[JSON.stringify(p)]);
}
async function count(db:FixtureDb,t:string){return Number((await db.query<{n:number}>("select count(*)::int n from "+t)).rows[0].n);}

async function officialFixture(db:FixtureDb,extra=false){
 const seed=await fixture(db,["SUPPORT"]),leg=seed.input.legs[0],old=leg.original,t=Date.now(),stamp=(n:number)=>new Date(t+n).toISOString();
 const selection=old.playerName+" Over 49.5 rushing yards";
 const source:Snapshot={...old,line:"49.5",side:"over",marketLabel:"Full game · Over 49.5 rushing yards",finalRuleIds:["R-01"],
 selectionGate:{version:"2026-10-16.r1",player_name:old.playerName,market:"Full game · Over 49.5 rushing yards",stat:"rushing_yards",threshold:49.5,direction:"over",phase:"pregame",position:"RB",team:"SEA",
 quote_observed_at:old.quoteObservedAt,quote_source_url:"https://example.test/quote",copy_text:selection,model_probability:0.8,
 history_window:"latest_consecutive_games",history_source_url:"https://example.test/logs",
 history:Array.from({length:5},(_,i)=>({game_id:"history-"+i,value:70+i,played_at:stamp(-(i+1)*86400000),source_url:"https://example.test/log"})),
 model_id:"synthetic-approved",historical_cutoff:stamp(-86400000),generated_at:stamp(-20000),forecast_source_url:"https://example.test/model",input_hashes:{test:"synthetic-hash"},
 opportunity_case:"Synthetic role",failure_path:"Synthetic failure",role_source_url:"https://example.test/role",availability_source_url:"https://example.test/active",availability_verified:true,game_script_review:"Synthetic review",
 quote_observation_id:old.observationId,initial_quote_observation_id:old.observationId}};
 const analysis=randomUUID();
 await db.query("insert into public.analysis_versions(id,game_id,version,title,sections) values($1,$2,1,'Synthetic',$3)",[analysis,old.fixtureId,JSON.stringify({selection_gate:source.selectionGate})]);
 await db.exec("insert into private.nfl_selection_model_approvals(model_id,markets,validation_url,approved_at,phases,positions,line_min,line_max,odds_min,odds_max) values('synthetic-approved',array['rushing_yards'],'https://example.test/validation',now()-interval '1 day',array['pregame'],array['RB'],1,100,-300,-100) on conflict do nothing");
 const sources=(await db.query<Source>("select to_jsonb(o) observation,to_jsonb(g) game,to_jsonb(a) analysis from public.source_observations o join public.games g on g.id=o.game_id join public.analysis_versions a on a.game_id=g.id where a.id=$1",[analysis])).rows;
 const known=JSON.parse(JSON.stringify({game:sources[0].game,analysis:sources[0].analysis,markets:[]}));
 const row={game_id:old.fixtureId,stage_id:seed.input.release.stage_id,analysis_id:analysis,market:"Player Prop",selection,recommended_line:49.5,direction:"over",odds:-170,
 book:"FanDuel",model_probability:80,market_probability:63,edge:17,confidence:80,risk:20,stake_cents:100,
 predicted_close:"49.5",best_number:"49.5",bet_grade:"Synthetic",fear_index:0,timing:"Synthetic",why_like:"R-01 synthetic",why_lose:"Synthetic risk",
 playable_number:"49.5",pass_number:"50.5",raw_handoff:"Synthetic",market_info_url:null,gambly_url:null,rule_ids:["R-01"],known_at_publication:known};
 const input:Extract<Input,{kind:"official_picks"}>={kind:"official_picks",official:row,legs:[{row,original:source,latest:{...source}}],reviewerAvailable:true};
 const ctx:ReviewContext={enabled:true,publisherId:"publisher",now:stamp(0),maxQuoteAgeMs:900000,maxReceiptAgeMs:900000,maxAvailabilityAgeMs:900000,maxEvidenceAgeMs:900000,reviewerKeys:new Map([["key",{reviewerId:"reviewer",publicKey}]])};
 const body:Omit<Receipt,"signature">={...leg.receipt!,receiptId:randomUUID(),fingerprint:fingerprint(nflReviewPick(input,0))};
 input.legs[0].receipt={...body,signature:sign(null,receiptBytes(body),privateKey).toString("base64")};
 const plan=planNflPublication(input,ctx);assert.equal(plan.state,"READY");
 const batch:Omit<BatchAuthorization,"signature">={id:randomUUID(),manifest:plan.manifest,reviewerId:"reviewer",keyId:"key",reviewedAt:stamp(-10000),expiresAt:stamp(200000)};
 const auth={...batch,signature:sign(null,batchAuthorizationBytes(batch),privateKey).toString("base64")};
 const prepared=prepareNflDatabaseReview(input,ctx,randomUUID(),sources,auth);assert.equal(prepared.outcome,"READY");
 if(extra)await db.query("insert into public.target_legs(id,game_id,analysis_version_id,selection,status,current_number,current_odds,edge,model_probability,market_probability,confidence,created_at) values($1,$2,$3,'Unreviewed synthetic edge extra','BETTABLE','49.5',-170,10,75,65,80,now())",[randomUUID(),old.fixtureId,analysis]);
 return {input,prepared,row,request:randomUUID()};
}
async function callOfficial(db:FixtureDb,row:unknown,request:string,role="fixture_admin"){
 await db.exec("set role "+role);
 try{return (await db.query<{response:unknown}>("select private.publish('pick',$1,$2) response",[JSON.stringify(row),request])).rows[0].response;}
 finally{await db.exec("reset role");}
}

async function boot(db:FixtureDb){
 await db.exec(schema);
 await db.exec(`create role vq_oddsmaker_verifier;create role fixture_admin2;create schema auth;
 create function auth.uid() returns uuid language sql as $$select case current_setting('role') when 'fixture_admin' then '00000000-0000-4000-8000-000000000001'::uuid when 'fixture_admin2' then '00000000-0000-4000-8000-000000000002'::uuid else null end$$;
 create or replace function private.is_admin() returns boolean language sql as $$select current_setting('role') in ('fixture_admin','fixture_admin2')$$;
 grant usage on schema private to fixture_admin2;grant execute on function private.publish(text,jsonb,uuid) to fixture_admin2;
 create table public.nba_games(id uuid primary key,season_type integer,tipoff_tbd boolean,tipoff timestamptz,status text);
 create table public.nba_observations(id uuid primary key,game_id uuid not null references public.nba_games(id),kind text,observed_at timestamptz,recorded_at timestamptz,payload jsonb,fingerprint text);
 create table public.nba_research_legs(id bigint generated always as identity primary key,game_id uuid not null,observation_id uuid not null,player text,market text,line numeric,book text,odds integer,quote_observed_at timestamptz,history jsonb,cleared integer,sample integer,median numeric,break_even numeric,edge_points numeric,why text,risk text,sources jsonb,published_at timestamptz not null default now(),expires_at timestamptz,unique(game_id,player,market));
 create view public.nba_research_results as select 'PENDING'::text result from public.nba_research_legs;
 grant usage on schema private to service_role;grant select,insert,truncate,trigger on public.nba_research_legs to service_role;`);
 await db.exec(nbaExisting);await db.exec(nbaGate);await db.exec(gate);await db.exec(intakeSql);await db.exec(linkSql);await db.exec(replaySql);await db.exec(rawSql);await db.exec(captureSql);await db.exec(rawPendingSql);
 await db.exec("grant execute on function private.oddsmaker_capture_official_nfl(text,jsonb,uuid) to fixture_admin,fixture_admin2");
 await db.query("insert into private.oddsmaker_nfl_keys values('key','reviewer',$1,null)",[fp]);
 await db.query("insert into private.oddsmaker_nba_keys values('key','reviewer',$1,null)",[fp]);
}
async function role<T>(db:FixtureDb,name:string,fn:()=>Promise<T>){await db.exec("set role "+name);try{return await fn()}finally{await db.exec("reset role")}}
const sourcePolicy:SourcePolicy={version:"2",maxAgeMs:{MARKET:900000,AVAILABILITY:900000,MATCHUP:86400000},maxReviewAgeMs:900000};
const proofRegistry=new Map([["key",{principal:"reviewer",key:publicKey,revoked:false}]]);
function makeLink(p:Pending,pick:ReturnType<typeof nflReviewPick>,receipt:Receipt){
 const t=Date.parse(receipt.reviewedAt);
 const proofBody:Omit<ReviewProof,"signature">={receiptId:receipt.receiptId,pendingHash:pendingDigest(p),pickFingerprint:fingerprint(pick),reviewerId:"reviewer",keyId:"key",decision:receipt.verdict,
 reviewedAt:receipt.reviewedAt,expiresAt:receipt.expiresAt,policyVersion:sourcePolicy.version,evidence:[
 {role:"MARKET",url:"https://example.test/market",sourceId:"book",recordId:"original-quote",sourceObservedAt:pick.quoteObservedAt,retrievedAt:new Date(t-1000).toISOString(),sha256:"a".repeat(64),upstreamReceiptSha256:"1".repeat(64)},
 {role:"AVAILABILITY",url:"https://example.test/availability",sourceId:"team",recordId:"original-active",sourceObservedAt:pick.availabilityVerifiedAt,retrievedAt:new Date(t-1000).toISOString(),sha256:"b".repeat(64),upstreamReceiptSha256:"2".repeat(64)},
 {role:"MATCHUP",url:"https://example.test/matchup",sourceId:"stats",recordId:"original-history",sourceObservedAt:new Date(t-60000).toISOString(),retrievedAt:new Date(t-1000).toISOString(),sha256:"c".repeat(64),upstreamReceiptSha256:"3".repeat(64)}]};
 const proof={...proofBody,signature:sign(null,sourceProofBytes(proofBody),privateKey).toString("base64")};
 return prepareBoundProof(p,pick,receipt,proof,sourcePolicy,new Date().toISOString(),proofRegistry);
}
async function submitBound(db:FixtureDb,p:Pending){
 return role(db,"vq_oddsmaker_intake_producer",()=>db.query("select private.oddsmaker_submit_pending($1)",[JSON.stringify(serializeBoundPending(p))]));
}
function nflPending(input:Input):Pending{
 const picks=input.legs.map((_,i)=>nflReviewPick(input,i));
 const submitted=Math.min(...input.legs.map(l=>Date.parse(l.receipt!.reviewedAt)))-1000;
 return {id:randomUUID(),kind:input.kind,publisher:"fixture-publisher",payload:JSON.parse(JSON.stringify(input.kind==="candidate_releases"?input.release:input.official)),picks,submittedAt:new Date(submitted).toISOString()};
}
async function linkNfl(db:FixtureDb,input:Input,prepared:ReturnType<typeof prepareNflDatabaseReview>){
 const p=nflPending(input);await submitBound(db,p);
 const proofs=input.legs.map((leg,i)=>makeLink(p,p.picks[i],leg.receipt!));
 await role(db,"vq_oddsmaker_nfl_verifier",()=>db.query("select private.oddsmaker_link_nfl_pending($1,$2,$3)",[p.id,prepared.review_id,JSON.stringify(proofs)]));
 return p;
}


function scoped(db:FixtureDb,name:string):ScopedSql{
 return {query:async<T>(statement:string,params?:readonly unknown[])=>role(db,name,()=>db.query<T>(statement,params?[...params]:[]))};
}
function materialFor(d:DurableDraft,input:Input,sources:readonly Source[],version="2",marketClass:"SYNTHETIC_FIXTURE"|"SAME_UPSTREAM_RECHECK"|"INDEPENDENT_SOURCE"="SYNTHETIC_FIXTURE"){
 const picks=input.legs.map((_,i)=>nflReviewPick(input,i));
 const pending:Pending={id:d.id,kind:input.kind,publisher:"fixture-publisher",payload:JSON.parse(JSON.stringify(input.kind==="candidate_releases"?input.release:input.official)),picks,submittedAt:d.admittedAt};
 const reviews=input.legs.map((leg,i)=>{
  const pick=picks[i],body:Omit<Receipt,'signature'>={...leg.receipt!,receiptId:randomUUID(),reviewedAt:new Date().toISOString()};
  const receipt={...body,signature:sign(null,receiptBytes(body),privateKey).toString('base64')},at=Date.parse(receipt.reviewedAt);
  const b:Omit<ReviewProof,"signature">={receiptId:receipt.receiptId,pendingHash:pendingDigest(pending),pickFingerprint:fingerprint(pick),reviewerId:"reviewer",keyId:"key",decision:receipt.verdict,reviewedAt:receipt.reviewedAt,expiresAt:receipt.expiresAt,policyVersion:version,evidence:[
   {role:"MARKET",url:"https://example.test/market",classification:marketClass,sourceId:"book",recordId:"quote",sourceObservedAt:pick.quoteObservedAt,retrievedAt:new Date(at-1000).toISOString(),sha256:"a".repeat(64),upstreamReceiptSha256:"1".repeat(64)},
   {role:"AVAILABILITY",url:"https://example.test/avail",classification:marketClass==='SYNTHETIC_FIXTURE'?'SYNTHETIC_FIXTURE':'INDEPENDENT_SOURCE',sourceId:"team",recordId:"active",sourceObservedAt:pick.availabilityVerifiedAt,retrievedAt:new Date(at-1000).toISOString(),sha256:"b".repeat(64),upstreamReceiptSha256:"2".repeat(64)},
   {role:"MATCHUP",url:"https://example.test/history",classification:marketClass==='SYNTHETIC_FIXTURE'?'SYNTHETIC_FIXTURE':'INDEPENDENT_SOURCE',sourceId:"stats",recordId:"history",sourceObservedAt:new Date(at-60000).toISOString(),retrievedAt:new Date(at-1000).toISOString(),sha256:"c".repeat(64),upstreamReceiptSha256:"3".repeat(64)}]};
  const proof={...b,signature:sign(null,sourceProofBytes(b),privateKey).toString("base64")};
  return {pick,receipt,proof};
 });
 const exact={...input,legs:input.legs.map((l,i)=>({...l,receipt:reviews[i].receipt}))} as Input;
 return {pending,reviews,source:{kind:'nfl' as const,input:exact,sources}};
}

async function nflSources(db:FixtureDb,input:Input){const sources:Source[]=[];for(const leg of input.legs)sources.push((await db.query<Source>("select to_jsonb(o) observation,to_jsonb(g) game from public.source_observations o join public.games g on g.id=o.game_id where o.id=$1",[leg.original.observationId])).rows[0]);return sources;}
const shadowScope={execution:"OFFLINE_SYNTHETIC" as const,mode:"SHADOW" as const,publisherPrincipal:"fixture-publisher"};
const enforceScope={...shadowScope,mode:"ENFORCE" as const};
test("durable producer admission and independent shadow worker: source receipt, missing/timeout retries, actual isolated publication only after independent re-review",async()=>{
 const db=new PGlite();try{
 await boot(db);
 await db.exec("update private.oddsmaker_intake_policy set mode='SHADOW',version=2,raw_retry_seconds=1");
 const admission=durableResearchAdmission(scoped(db,"vq_oddsmaker_intake_producer"));
 const reader=new DurableShadowReader(scoped(db,"vq_oddsmaker_intake_reader"),scoped(db,"vq_oddsmaker_intake_auditor"),scoped(db,"vq_oddsmaker_nfl_verifier"));
 const policy={...sourcePolicy,version:"2"};
 const f=await fixture(db,["SUPPORT","HOLD"]),missing=await fixture(db,["SUPPORT"]),timed=await fixture(db,["SUPPORT"]);
 const docs=new Map<string,Input>();for(const [i,name] of [[f,"support"],[missing,"missing"],[timed,"timeout"]] as const){
  const routed=await dispatchResearchBoardRelease("SHADOW",i.input.release,{fixtureOnly:true,scenario:name},()=>{throw Error("PUBLISHER_FORBIDDEN")},admission);docs.set(routed.draft.id,i.input);
 }
 const supportDraft=(await reader.unresolved(3)).find(d=>(d.hints as {scenario:string}).scenario==='support')!;
 const result=await reviewDurableShadowBatch(reader,async(d,signal)=>{
  const h=d.hints as {scenario:string};if(h.scenario==="missing")return null;
  if(h.scenario==="timeout")return new Promise(resolve=>signal.addEventListener("abort",()=>resolve(null),{once:true}));
  return materialFor(d,docs.get(d.id)!,await nflSources(db,docs.get(d.id)!));
 },policy,proofRegistry,3,20,shadowScope);
 assert.deepEqual(result,{reviewed:3,held:2,shadow_support:1,shadow_recheck:0,timeouts:1,publication_attempts:0});
 assert.equal(await count(db,"public.candidate_releases"),0);
 assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),0);
 assert.equal(await count(db,"private.oddsmaker_producer_draft_outcomes"),3);
 assert.equal((await reader.unresolved(10)).length,0);
 await new Promise(resolve=>setTimeout(resolve,1100));
 const retry=await reviewDurableShadowBatch(reader,async()=>null,policy,proofRegistry,2,20,shadowScope);
 assert.equal(retry.held,2);assert.equal(await count(db,"private.oddsmaker_producer_draft_outcomes"),5);
 await new Promise(resolve=>setTimeout(resolve,1100));
 const last=await reviewDurableShadowBatch(reader,async()=>null,policy,proofRegistry,2,20,shadowScope);
 assert.equal(last.held,2);assert.equal(await count(db,"private.oddsmaker_producer_draft_outcomes"),7);
 assert.equal((await reader.unresolved(10)).length,0);
 assert.equal(await count(db,"public.candidate_releases"),0);
 // Shadow verification cannot issue a permit. Separately authorize the disposable
 // ENFORCE policy and repeat the exact original independent receipt/link review.
 await db.exec("update private.oddsmaker_intake_policy set mode='ENFORCE',version=3;update private.oddsmaker_nfl_policy set mode='ENFORCE',version=2");
 const reviewed=materialFor(supportDraft,f.input,await nflSources(db,f.input),"3");
 await assert.rejects(role(db,"vq_oddsmaker_intake_producer",()=>db.query("select private.oddsmaker_submit_pending($1)",[JSON.stringify({...serializeBoundPending(reviewed.pending),rawDraftId:supportDraft.id})])),/ODDSMAKER_RAW_PENDING_NOT_RECONCILED/);
 assert.equal(await count(db,"public.candidate_releases"),0);
 const context:ReviewContext={enabled:true,publisherId:"publisher",now:new Date().toISOString(),maxQuoteAgeMs:900000,maxReceiptAgeMs:900000,maxAvailabilityAgeMs:900000,maxEvidenceAgeMs:900000,reviewerKeys:new Map([["key",{reviewerId:"reviewer",publicKey}]])};
 const fresh=await fixture(db,["SUPPORT","HOLD"]);
 const freshRoute=await dispatchResearchBoardRelease("SHADOW",fresh.input.release,{fixtureOnly:true,scenario:"fresh-enforce"},()=>{throw Error("PUBLISHER_FORBIDDEN")},admission);
 const freshDraft=(await reader.unresolved(10)).find(d=>d.id===freshRoute.draft.id)!;
 assert.ok(freshDraft);
 const freshMaterial=materialFor(freshDraft,fresh.input,await nflSources(db,fresh.input),"3");
 const next=await reviewDurableShadowBatch(reader,async d=>d.id===freshDraft.id?freshMaterial:null,{...sourcePolicy,version:"3"},proofRegistry,1,20,enforceScope);
 assert.equal(next.shadow_support,1);
 assert.equal((await db.query<{outcome:string}>("select outcome from private.oddsmaker_producer_draft_outcomes where draft_id=$1",[freshDraft.id])).rows[0].outcome,"REVIEW_SUPPORT");
 assert.equal(await count(db,"public.candidate_releases"),0);
 const freshInput=freshMaterial.source.input;
 const freshContext:ReviewContext={...context,now:new Date().toISOString()};
 const freshPlan=planNflPublication(freshInput,freshContext);assert.equal(freshPlan.state,"READY");
 const freshBatch:Omit<BatchAuthorization,"signature">={id:randomUUID(),manifest:freshPlan.manifest,reviewerId:"reviewer",keyId:"key",reviewedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+100000).toISOString()};
 const freshAuth={...freshBatch,signature:sign(null,batchAuthorizationBytes(freshBatch),privateKey).toString("base64")};freshContext.now=new Date().toISOString();
 const freshPrepared=prepareNflDatabaseReview(freshInput,freshContext,randomUUID(),freshMaterial.source.sources,freshAuth);assert.equal(freshPrepared.outcome,"READY");
 const bound={...serializeBoundPending(freshMaterial.pending),rawDraftId:freshDraft.id};
 for(const altered of [{...bound,pendingHash:"f".repeat(64)},{...bound,pickFingerprints:[...bound.pickFingerprints].reverse()},{...bound,fullPicks:[...bound.fullPicks].reverse()},{...bound,submittedAt:new Date(Date.parse(bound.submittedAt)-1).toISOString()},{...bound,pickFingerprints:bound.pickFingerprints.slice(0,1),fullPicks:bound.fullPicks.slice(0,1)}]){
  await assert.rejects(role(db,"vq_oddsmaker_intake_producer",()=>db.query("select private.oddsmaker_submit_pending($1)",[JSON.stringify(altered)])),/ODDSMAKER_RAW_PENDING_NOT_RECONCILED/);
 }
 await role(db,"vq_oddsmaker_intake_producer",()=>db.query("select private.oddsmaker_submit_pending($1)",[JSON.stringify(bound)]));
 const freshProofs=freshMaterial.reviews.map(x=>prepareBoundProof(freshMaterial.pending,x.pick,x.receipt,x.proof,{...sourcePolicy,version:"3"},new Date().toISOString(),proofRegistry));
 // Legitimately re-sign an altered rationale under the same receipt ID and exact pick.
 const changedInput=structuredClone(freshInput);
 const oldReceipt=changedInput.legs[0].receipt!;
 const changedReceipt={...oldReceipt,reasoning:"Altered signed rationale"};
 changedReceipt.signature=sign(null,receiptBytes(changedReceipt),privateKey).toString("base64");
 changedInput.legs[0].receipt=changedReceipt;
 const changedPlan=planNflPublication(changedInput,freshContext);
 const changedBatch={...freshBatch,manifest:changedPlan.manifest};
 const changedAuth={...changedBatch,signature:sign(null,batchAuthorizationBytes(changedBatch),privateKey).toString("base64")};
 const changedPrepared=prepareNflDatabaseReview(changedInput,freshContext,randomUUID(),freshMaterial.source.sources,changedAuth);
 assert.equal(changedPrepared.outcome,"READY");
 assert.equal(changedPrepared.receipts[0].effective_expires_at,freshPrepared.receipts[0].effective_expires_at);
 await db.exec("set role vq_oddsmaker_nfl_verifier;begin");
 try{
  await db.query("select private.oddsmaker_nfl_register($1)",[JSON.stringify(changedPrepared)]);
  await assert.rejects(db.query("select private.oddsmaker_link_nfl_pending($1,$2,$3)",[freshDraft.id,changedPrepared.review_id,JSON.stringify(freshProofs)]),/ODDSMAKER_RAW_DECISION_RECEIPT_MISMATCH/);
 }finally{await db.exec("rollback;reset role");}
 await register(db,freshPrepared);
 await role(db,"vq_oddsmaker_nfl_verifier",()=>db.query("select private.oddsmaker_link_nfl_pending($1,$2,$3)",[freshDraft.id,freshPrepared.review_id,JSON.stringify(freshProofs)]));
 await insert(db,freshPrepared.output);
 await assert.rejects(insert(db,freshPrepared.output,"on conflict do nothing"),/ODDSMAKER_EXISTING_PUBLICATION/);
 assert.equal(await count(db,"public.candidate_releases"),1);assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),1);
 }finally{await db.close();}
});
test("actual NBA RPC payload and official manual request capture, real admin/route scopes, missing independent source HOLD",async()=>{
 const db=new PGlite();try{
 await boot(db);
 await db.exec("update private.oddsmaker_intake_policy set mode='SHADOW',version=2,raw_retry_seconds=1");
 const o=await officialFixture(db),authenticated=scoped(db,"fixture_admin");
 await assert.rejects(captureOfficialNfl(scoped(db,"service_role"),"pick",o.row,o.request),/permission denied/);
 await assert.rejects(captureOfficialNfl(authenticated,"analysis",o.row,o.request),/ODDSMAKER_OFFICIAL_CAPTURE_SCOPE/);
 const officialId=await captureOfficialNfl(authenticated,"pick",o.row,o.request);
 const t=Date.now(),stamp=(n:number)=>new Date(t+n).toISOString(),game=randomUUID(),obs=randomUUID();
 const payload={observation_id:obs,player:"Synthetic NBA",market:"player_rebounds",book:"fixture",odds:-170,line:"11.5",history:[],why:"Synthetic",risk:"Synthetic",sources:[]};
 await db.query("insert into public.nba_games values($1,2,false,$2,'STATUS_SCHEDULED')",[game,stamp(3600000)]);
 await db.query("insert into public.nba_observations values($1,$2,'prop',$3,$3,$4,$5)",[obs,game,stamp(-60000),JSON.stringify({market:payload.market,book:payload.book,outcomes:[{name:"Over",description:payload.player,point:11.5,price:-170}]}),"a".repeat(64)]);
 const producer=scoped(db,"vq_oddsmaker_intake_producer");
 await assert.rejects(captureNbaResearch(producer,{...payload,observation_id:randomUUID()}),/ODDSMAKER_NBA_OBSERVATION_UNKNOWN/);
 const nbaId=await captureNbaResearch(producer,payload);
 const reader=new DurableShadowReader(scoped(db,"vq_oddsmaker_intake_reader"),scoped(db,"vq_oddsmaker_intake_auditor"),scoped(db,"vq_oddsmaker_nfl_verifier"));
 const rows=await reader.unresolved(10);
 assert.deepEqual(rows.map(r=>[r.id,r.kind]),[[officialId,"official_picks"],[nbaId,"nba_research_legs"]]);
 assert.deepEqual(rows[0].payload,o.row);assert.deepEqual(rows[1].payload,payload);
 const result=await reviewDurableShadowBatch(reader,async()=>null,{...sourcePolicy,version:"2"},proofRegistry,10,20,shadowScope);
 assert.equal(result.held,2);assert.equal(result.publication_attempts,0);
 assert.equal(await count(db,"public.official_picks"),0);assert.equal(await count(db,"public.nba_research_legs"),0);
 assert.equal(await count(db,"private.oddsmaker_producer_draft_outcomes"),2);
 // Actual official RPC in enforce mode: no exact permit means explicit denial,
 // not a leaked SELECT INTO STRICT no-data exception or partial receipt/write.
 await db.exec("update private.oddsmaker_intake_policy set mode='ENFORCE',version=3;update private.oddsmaker_nfl_policy set mode='ENFORCE',version=2");
 const tables=["public.official_picks","private.oddsmaker_exact_requests","private.publish_receipts","public.audit_events","private.push_deliveries","public.edge_releases"];
 const before=await Promise.all(tables.map(x=>count(db,x)));
 await assert.rejects(callOfficial(db,o.row,o.request),/ODDSMAKER_MISSING_PERMIT/);
 assert.deepEqual(await Promise.all(tables.map(x=>count(db,x))),before);
 }finally{await db.close();}
});

async function nbaRawFixture(db:FixtureDb,book="fixture"){
 const now=Date.now(),stamp=(d:number)=>new Date(now+d).toISOString(),game=randomUUID(),obs=randomUUID();
 const s:TrustedNbaSnapshot={observationId:obs,fixtureId:game,subjectId:"synthetic-athlete-"+game,athleteName:"Synthetic NBA",market:"player_rebounds",book,line:"11.5",americanOdds:-170,side:"Over",period:"full",quoteObservedAt:stamp(-60000),startsAt:stamp(3600000),availabilityVerifiedAt:stamp(-50000),availabilityConfirmed:true,observationFingerprint:"a".repeat(64)};
 const payload:NbaResearchPayload={observation_id:obs,player:s.athleteName,market:s.market,book:s.book,odds:-170,line:s.line,history:Array.from({length:5},(_,i)=>({date:stamp(-(i+2)*86400000).slice(0,10),value:14+i})),why:"Synthetic",risk:"Synthetic",sources:["https://example.test/research"]};
 await db.query("insert into public.nba_games values($1,2,false,$2,'STATUS_SCHEDULED')",[game,s.startsAt]);
 await db.query("insert into public.nba_observations values($1,$2,'prop',$3,$3,$4,$5)",[obs,game,s.quoteObservedAt,JSON.stringify({market:s.market,book:s.book,outcomes:[{name:"Over",description:s.athleteName,point:11.5,price:-170}]}),s.observationFingerprint]);
 const observation=(await db.query<{o:Record<string,unknown>}>("select to_jsonb(o) o from public.nba_observations o where id=$1",[obs])).rows[0].o;
 const id=await captureNbaResearch(scoped(db,"vq_oddsmaker_intake_producer"),payload);
 return {s,payload,observation,id};
}
function nbaMaterial(d:DurableDraft,f:Awaited<ReturnType<typeof nbaRawFixture>>,version:string,marketClass:"SYNTHETIC_FIXTURE"|"SAME_UPSTREAM_RECHECK"|"INDEPENDENT_SOURCE"="SYNTHETIC_FIXTURE",wrong:"none"|"pick"|"source"|"principal"="none"){
 const exact=attestationPick(f.payload,f.s),pick=wrong==="pick"?{...exact,subjectId:"unrelated-athlete"}:exact;
 const pending:Pending={id:d.id,kind:"nba_research_legs",publisher:wrong==="principal"?"wrong-principal":"fixture-publisher",payload:JSON.parse(JSON.stringify(f.payload)),picks:[pick],submittedAt:d.admittedAt};
 const now=Date.now(),stamp=(n:number)=>new Date(now+n).toISOString();
 const evidence:Receipt["evidence"]=[{role:"MARKET",url:"https://example.test/market",retrievedAt:stamp(-1000),sha256:"a".repeat(64)},{role:"AVAILABILITY",url:"https://example.test/active",retrievedAt:stamp(-1000),sha256:"b".repeat(64)},{role:"MATCHUP",url:"https://example.test/history",retrievedAt:stamp(-1000),sha256:"c".repeat(64)}];
 const body:Omit<Receipt,"signature">={receiptId:randomUUID(),fingerprint:fingerprint(pick),reviewerId:"reviewer",keyId:"key",verdict:"SUPPORT",reasoning:"Synthetic source fixture",evidence,reviewedAt:stamp(0),expiresAt:stamp(120000)};
 const receipt={...body,signature:sign(null,receiptBytes(body),privateKey).toString("base64")};
 const pb:Omit<ReviewProof,"signature">={receiptId:receipt.receiptId,pendingHash:pendingDigest(pending),pickFingerprint:fingerprint(pick),reviewerId:"reviewer",keyId:"key",decision:"SUPPORT",reviewedAt:body.reviewedAt,expiresAt:body.expiresAt,policyVersion:version,evidence:evidence.map((e,i)=>({...e,classification:i===0?marketClass:marketClass==="SYNTHETIC_FIXTURE"?"SYNTHETIC_FIXTURE":"INDEPENDENT_SOURCE",sourceId:"fixture-"+i,recordId:"original-"+i,sourceObservedAt:i===0?f.s.quoteObservedAt:i===1?f.s.availabilityVerifiedAt:stamp(-300000),upstreamReceiptSha256:String(i+1).repeat(64)}))};
 const proof={...pb,signature:sign(null,sourceProofBytes(pb),privateKey).toString("base64")};
 return {pending,reviews:[{pick,receipt,proof}],source:{kind:"nba" as const,payload:f.payload,original:f.s,latest:f.s,observation:wrong==="source"?{...f.observation,id:randomUUID()}:f.observation}};
}
test("NBA exact raw materialization positive, unrelated signed pick/source/principal denied, real recheck classification and fresh enforce writer",async()=>{
 const db=new PGlite();try{
 await boot(db);
 await db.exec("update private.oddsmaker_intake_policy set mode='SHADOW',version=2,raw_retry_seconds=1");
 const reader=new DurableShadowReader(scoped(db,"vq_oddsmaker_intake_reader"),scoped(db,"vq_oddsmaker_intake_auditor"),scoped(db,"vq_oddsmaker_verifier"));
 const f=await nbaRawFixture(db),badPick=await nbaRawFixture(db),badSource=await nbaRawFixture(db),badPrincipal=await nbaRawFixture(db);
 const all=new Map([[f.id,f],[badPick.id,badPick],[badSource.id,badSource],[badPrincipal.id,badPrincipal]]);
 const r=await reviewDurableShadowBatch(reader,async d=>nbaMaterial(d,all.get(d.id)!,"2","SYNTHETIC_FIXTURE",d.id===badPick.id?"pick":d.id===badSource.id?"source":d.id===badPrincipal.id?"principal":"none"),{...sourcePolicy,version:"2"},proofRegistry,4,20,shadowScope);
 assert.equal(r.shadow_support,1);assert.equal(r.held,3);assert.equal(await count(db,"public.nba_research_legs"),0);
 const empty=await nbaRawFixture(db);
 await assert.rejects(role(db,"vq_oddsmaker_verifier",()=>db.query("select private.oddsmaker_record_raw_attempt($1,1,'SHADOW_SUPPORT','bad','{}')",[empty.id])),/ODDSMAKER_RAW_POSITIVE_SCOPE/);
 await reviewDurableShadowBatch(reader,async()=>null,{...sourcePolicy,version:"2"},proofRegistry,1,20,shadowScope);
 await db.exec("update private.oddsmaker_intake_policy set raw_execution_scope='REAL',version=3");
 const real=await nbaRawFixture(db);
 const realScope={execution:"REAL" as const,mode:"SHADOW" as const,publisherPrincipal:"fixture-publisher"};
 const realResult=await reviewDurableShadowBatch(reader,async d=>d.id===real.id?nbaMaterial(d,real,"3","SAME_UPSTREAM_RECHECK"):null,{...sourcePolicy,version:"3"},proofRegistry,10,20,realScope);
 assert.equal(realResult.shadow_recheck,1);assert.equal(realResult.shadow_support,0);
 const synthetic=await nbaRawFixture(db);
 const reject=await reviewDurableShadowBatch(reader,async d=>d.id===synthetic.id?nbaMaterial(d,synthetic,"3"):null,{...sourcePolicy,version:"3"},proofRegistry,10,20,realScope);
 assert.equal(reject.shadow_support,0);
 await db.exec("update private.oddsmaker_intake_policy set mode='ENFORCE',raw_execution_scope='REAL',version=4;update private.oddsmaker_nba_policy set mode='ENFORCE',policy_version=policy_version+1");
 const recheck=await nbaRawFixture(db);
 const recheckDraft=(await reader.unresolved(10)).find(d=>d.id===recheck.id)!;
 const recheckMaterial=nbaMaterial(recheckDraft,recheck,"4","SAME_UPSTREAM_RECHECK");
 const onlyRecheck=await reviewDurableShadowBatch(reader,async d=>d.id===recheck.id?recheckMaterial:null,{...sourcePolicy,version:"4"},proofRegistry,10,20,{...realScope,mode:"ENFORCE"});
 assert.equal(onlyRecheck.shadow_recheck,1);
 await assert.rejects(role(db,"vq_oddsmaker_intake_producer",()=>db.query("select private.oddsmaker_submit_pending($1)",[JSON.stringify({...serializeBoundPending(recheckMaterial.pending),rawDraftId:recheck.id})])),/ODDSMAKER_RAW_PENDING_NOT_RECONCILED/);
 const fresh=await nbaRawFixture(db);
 const draft=(await reader.unresolved(10)).find(d=>d.id===fresh.id)!;assert.ok(draft);
 // REAL-mode control is entirely synthetic local data and keys, tagged as independent to exercise policy only.
 const old=nbaMaterial({...draft,id:f.id},f,"4","INDEPENDENT_SOURCE");
 await assert.rejects(role(db,"vq_oddsmaker_intake_producer",()=>db.query("select private.oddsmaker_submit_pending($1)",[JSON.stringify({...serializeBoundPending(old.pending),rawDraftId:f.id})])),/ODDSMAKER_RAW_PENDING_NOT_RECONCILED/);
 const material=nbaMaterial(draft,fresh,"4","INDEPENDENT_SOURCE");
 const next=await reviewDurableShadowBatch(reader,async d=>d.id===fresh.id?material:null,{...sourcePolicy,version:"4"},proofRegistry,10,20,{...realScope,mode:"ENFORCE"});
 assert.equal(next.shadow_support,1);assert.equal(await count(db,"public.nba_research_legs"),0);
 assert.equal((await db.query<{outcome:string}>("select outcome from private.oddsmaker_producer_draft_outcomes where draft_id=$1",[fresh.id])).rows[0].outcome,"REVIEW_SUPPORT");
 const {pick,receipt,proof}=material.reviews[0];
 const prepared=prepareNbaResearchAttestation({payload:fresh.payload,original:fresh.s,latest:fresh.s,receipt,trustedContext:{enabled:true,publisherId:"nba-research-publisher",now:new Date().toISOString(),maxQuoteAgeMs:900000,maxAvailabilityAgeMs:900000,maxReceiptAgeMs:900000,maxEvidenceAgeMs:900000,consumedReceiptIds:new Set(),reviewerKeys:new Map([["key",{reviewerId:"reviewer",publicKey}]])}});
 if(!prepared.ok)throw Error(prepared.reason);
 const [data,subject,obs,key,bytes,sig,avail]=prepared.sql;
 const rpc=()=>role(db,"service_role",()=>db.query("select private.publish_nba_research_leg($1)",[JSON.stringify(fresh.payload)]));
 await role(db,"vq_oddsmaker_intake_producer",()=>db.query("select private.oddsmaker_submit_pending($1)",[JSON.stringify({...serializeBoundPending(material.pending),rawDraftId:fresh.id})]));
 const rawOutcome=(await db.query<{name:string;evidence:Record<string,unknown>}>("select outcome name,evidence from private.oddsmaker_producer_draft_outcomes where draft_id=$1",[fresh.id])).rows[0];
 const linked=prepareRawEnforcementProofs(draft,material.pending,material.reviews,{...sourcePolicy,version:"4"},proofRegistry,"REAL",rawOutcome)[0];
 const changedReceipt={...receipt,reasoning:"Altered signed rationale",evidence:receipt.evidence.map((e,i)=>i===2?{...e,sha256:"e".repeat(64)}:e)};
 changedReceipt.signature=sign(null,receiptBytes(changedReceipt),privateKey).toString("base64");
 assert.throws(()=>prepareRawEnforcementProofs(draft,material.pending,[{pick,receipt:changedReceipt,proof}],{...sourcePolicy,version:"4"},proofRegistry,"REAL",rawOutcome),/ODDSMAKER_RAW_ENFORCEMENT_PROOF/);
 const changedBytes=receiptBytes(changedReceipt).toString("base64");
 await db.exec("set role vq_oddsmaker_verifier;begin");
 try{
  await db.query("select private.oddsmaker_attest_nba_research($1,$2,$3,$4,decode($5,'base64'),decode($6,'base64'),$7)",[data,subject,obs,key,changedBytes,changedReceipt.signature,avail]);
  await assert.rejects(db.query("select private.oddsmaker_link_nba_pending($1,$2,$3)",[fresh.id,receipt.receiptId,JSON.stringify(linked)]),/ODDSMAKER_RAW_DECISION_RECEIPT_MISMATCH/);
 }finally{await db.exec("rollback;reset role");}
 await role(db,"vq_oddsmaker_verifier",()=>db.query("select private.oddsmaker_attest_nba_research($1,$2,$3,$4,decode($5,'base64'),decode($6,'base64'),$7)",[data,subject,obs,key,bytes.toString("base64"),sig.toString("base64"),avail]));
 await assert.rejects(rpc(),/ODDSMAKER_PENDING_LINK_MISSING/);
 assert.throws(()=>prepareRawEnforcementProofs(draft,material.pending,material.reviews,{...sourcePolicy,version:"4"},proofRegistry,"OFFLINE_SYNTHETIC",rawOutcome),/ODDSMAKER_RAW_ENFORCEMENT_SCOPE/);
 assert.throws(()=>prepareRawEnforcementProofs({...draft,expiresAt:new Date(Date.now()-1).toISOString()},material.pending,material.reviews,{...sourcePolicy,version:"4"},proofRegistry,"REAL",rawOutcome),/ODDSMAKER_RAW_ENFORCEMENT_SCOPE/);
 const sameUpstream={...proof,evidence:proof.evidence.map(e=>e.role==="MARKET"?{...e,classification:"SAME_UPSTREAM_RECHECK" as const}:e)};
 sameUpstream.signature=sign(null,sourceProofBytes(sameUpstream),privateKey).toString("base64");
 assert.throws(()=>prepareRawEnforcementProofs(draft,material.pending,[{pick,receipt,proof:sameUpstream}],{...sourcePolicy,version:"4"},proofRegistry,"REAL",rawOutcome),/ODDSMAKER_RAW_ENFORCEMENT_SCOPE/);
 const bad=prepareBoundProof(material.pending,pick,receipt,sameUpstream,{...sourcePolicy,version:"4"},new Date().toISOString(),proofRegistry);
 await assert.rejects(role(db,"vq_oddsmaker_verifier",()=>db.query("select private.oddsmaker_link_nba_pending($1,$2,$3)",[fresh.id,receipt.receiptId,JSON.stringify(bad)])),/ODDSMAKER_RAW_REVIEW_PROOF_MISMATCH/);
 await role(db,"vq_oddsmaker_verifier",()=>db.query("select private.oddsmaker_link_nba_pending($1,$2,$3)",[fresh.id,receipt.receiptId,JSON.stringify(linked)]));
 await rpc();assert.equal(await count(db,"public.nba_research_legs"),1);assert.equal(await count(db,"private.oddsmaker_nba_consumption"),1);
 await assert.rejects(rpc(),/duplicate key value violates unique constraint/);
 assert.equal(await count(db,"public.nba_research_legs"),1);
 }finally{await db.close();}
});

/** Runs ONLY in the disposable GitHub PR postgres:17 service. Never reads a
 * database URL, Supabase config, secrets or production credentials. */
test("native PostgreSQL two-session actual writer and rollback acceptance",{skip:process.env.ODDSMAKER_NATIVE_PG!=="1",timeout:90000},async()=>{
 assert.equal(process.env.GITHUB_ACTIONS,"true","native fixture requires dedicated Actions runner");
 const {Client}=await import("pg");
 const client=()=>new Client({host:"127.0.0.1",port:55439,database:"oddsmaker_fixture",user:"oddsmaker_fixture_owner",password:"disposable-fixture-only",ssl:false,connectionTimeoutMillis:5000,query_timeout:15000,application_name:"oddsmaker-synthetic-fixture"});
 const a=client(),b=client(),monitor=client();
 const connected:InstanceType<typeof Client>[]=[];
 const dbFor=(c:InstanceType<typeof Client>):FixtureDb=>({
  async query<T=Record<string,unknown>>(statement:string,params?:unknown[]){const r=await c.query(statement,params);return {rows:r.rows as T[]};},
  async exec(statement:string){return c.query(statement);}
 });
 const db=dbFor(a),other=dbFor(b),observe=dbFor(monitor);
 const waitForBlock=async(waiter:number,blocker:number)=>{
  const deadline=Date.now()+5000;
  do{
   const r=await observe.query<{blocked:boolean}>("select $1::int=any(pg_blocking_pids($2::int)) blocked",[blocker,waiter]);
   if(r.rows[0].blocked)return;
   await new Promise(resolve=>setTimeout(resolve,50));
  }while(Date.now()<deadline);
  assert.fail("Expected independent backend to wait on the first transaction");
 };
 try{
  for(const c of [a,b,monitor]){await c.connect();connected.push(c);}
  for(const c of [db,other,observe]){
   const row=(await c.query<{db:string;username:string;version:string;pid:number;clean:boolean}>("select current_database() db,current_user username,current_setting('server_version_num') version,pg_backend_pid() pid,not exists(select 1 from pg_namespace where nspname='private') clean")).rows[0];
   assert.equal(row.db,"oddsmaker_fixture");assert.equal(row.username,"oddsmaker_fixture_owner");assert.match(row.version,/^17[0-9]{4}$/);assert.equal(row.clean,true);
   await c.exec("set statement_timeout='12s';set lock_timeout='8s';set timezone='UTC'");
  }
  const pa=(await db.query<{pid:number}>("select pg_backend_pid() pid")).rows[0].pid,pb=(await other.query<{pid:number}>("select pg_backend_pid() pid")).rows[0].pid;
  assert.notEqual(pa,pb);
  await boot(db);
  await db.exec("update private.oddsmaker_intake_policy set mode='ENFORCE',version=2;update private.oddsmaker_nfl_policy set mode='ENFORCE',version=2");
  const admission=durableResearchAdmission(scoped(db,"vq_oddsmaker_intake_producer"));
  const reader=new DurableShadowReader(scoped(db,"vq_oddsmaker_intake_reader"),scoped(db,"vq_oddsmaker_intake_auditor"),scoped(db,"vq_oddsmaker_nfl_verifier"));
  const prepare=async()=>{
   const f=await fixture(db,["SUPPORT","HOLD"]);
   const route=await dispatchResearchBoardRelease("SHADOW",f.input.release,{fixtureOnly:true},()=>{throw Error("PUBLISHER_FORBIDDEN")},admission);
   const d=(await reader.unresolved(10)).find(d=>d.id===route.draft.id)!;assert.ok(d);
   const material=materialFor(d,f.input,await nflSources(db,f.input),"2");
   const result=await reviewDurableShadowBatch(reader,async r=>r.id===d.id?material:null,sourcePolicy,proofRegistry,10,1000,enforceScope);
   assert.equal(result.shadow_support,1);assert.equal(result.publication_attempts,0);
   const input=material.source.input,ctx:ReviewContext={enabled:true,publisherId:"publisher",now:new Date().toISOString(),maxQuoteAgeMs:900000,maxReceiptAgeMs:900000,maxAvailabilityAgeMs:900000,maxEvidenceAgeMs:900000,reviewerKeys:new Map([["key",{reviewerId:"reviewer",publicKey}]])};
   const plan=planNflPublication(input,ctx);
   assert.equal(plan.state,"READY");
   const signed:Omit<BatchAuthorization,"signature">={id:randomUUID(),manifest:plan.manifest,reviewerId:"reviewer",keyId:"key",reviewedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+100000).toISOString()};
   const auth={...signed,signature:sign(null,batchAuthorizationBytes(signed),privateKey).toString("base64")};ctx.now=new Date().toISOString();
   const prepared=prepareNflDatabaseReview(input,ctx,randomUUID(),material.source.sources,auth);
   assert.equal(prepared.outcome,"READY");
   await register(db,prepared);
   await role(db,"vq_oddsmaker_intake_producer",()=>db.query("select private.oddsmaker_submit_pending($1)",[JSON.stringify({...serializeBoundPending(material.pending),rawDraftId:d.id})]));
   const outcome=(await db.query<{name:string;evidence:Record<string,unknown>}>("select outcome name,evidence from private.oddsmaker_producer_draft_outcomes where draft_id=$1",[d.id])).rows[0];
   const proofs=prepareRawEnforcementProofs(d,material.pending,material.reviews,sourcePolicy,proofRegistry,"OFFLINE_SYNTHETIC",outcome);
   await role(db,"vq_oddsmaker_nfl_verifier",()=>db.query("select private.oddsmaker_link_nfl_pending($1,$2,$3)",[d.id,prepared.review_id,JSON.stringify(proofs)]));
   return prepared;
  };
  const counts=async()=>Promise.all(["public.candidate_releases","private.oddsmaker_nfl_consumption","private.oddsmaker_nfl_publications","private.research_identities","private.nfl_selection_gate_decisions","private.push_deliveries","public.audit_events"].map(t=>count(observe,t)));
  await db.query("insert into public.push_subscriptions values($1,$2)",[randomUUID(),randomUUID()]);
  const first=await prepare(),before=await counts();
  await assert.rejects(role(db,"service_role",()=>db.query("select * from private.oddsmaker_producer_draft_outcomes")),/permission denied/);
  await assert.rejects(role(db,"service_role",()=>db.query("select private.oddsmaker_nfl_register($1)",[JSON.stringify(first)])),/permission denied/);
  await db.exec("begin;set local role service_role");
  await insert(db,first.output);
  // Independent session cannot see uncommitted publication or receipt consumption.
  assert.deepEqual(await counts(),before);
  await other.exec("set role service_role");
  const secondInsert=insert(other,first.output,"on conflict do nothing").then(()=>({ok:true as const}),error=>({ok:false as const,error}));
  await waitForBlock(pb,pa);
  await db.exec("rollback");
  const won=await secondInsert;assert.equal(won.ok,true,"rollback must free exact reviewed candidate for waiting writer");
  await other.exec("reset role");
  const one=await counts();assert.equal(one[0],before[0]+1);assert.equal(one[1],before[1]+1);assert.equal(one[2],before[2]+1);
  const second=await prepare();
  const beforeCommit=await counts();
  await db.exec("begin;set local role service_role");
  await insert(db,second.output);
  await other.exec("set role service_role");
  const duplicate=insert(other,second.output,"on conflict do nothing").then(()=>({ok:true as const}),error=>({ok:false as const,error}));
  await waitForBlock(pb,pa);
  await db.exec("commit");
  const denied=await duplicate;assert.equal(denied.ok,false);
  if(denied.ok===false)assert.match(String(denied.error),/ODDSMAKER_EXISTING_PUBLICATION/);
  await other.exec("reset role");
  const two=await counts();assert.equal(two[0],beforeCommit[0]+1);assert.equal(two[1],beforeCommit[1]+1);assert.equal(two[2],beforeCommit[2]+1);
  // A no-op conflict must not emit duplicate legacy decisions or pushes.
  for(let i=3;i<two.length;i++)assert.equal(two[i]-beforeCommit[i],one[i]-before[i]);
  // Actual NBA research RPC: hold one publication open and prove one-consume
  // rollback/retry across the same immutable observation and signed receipt.
  await db.exec("update private.oddsmaker_nba_policy set mode='ENFORCE',policy_version=policy_version+1");
  const nbaReader=new DurableShadowReader(scoped(db,"vq_oddsmaker_intake_reader"),scoped(db,"vq_oddsmaker_intake_auditor"),scoped(db,"vq_oddsmaker_verifier"));
  const n=await nbaRawFixture(db),nd=(await nbaReader.unresolved(10)).find(d=>d.id===n.id)!;
  const nm=nbaMaterial(nd,n,"2");const nr=await reviewDurableShadowBatch(nbaReader,async d=>d.id===n.id?nm:null,sourcePolicy,proofRegistry,10,1000,enforceScope);assert.equal(nr.shadow_support,1);
  const rec=nm.reviews[0].receipt,np=prepareNbaResearchAttestation({payload:n.payload,original:n.s,latest:n.s,receipt:rec,trustedContext:{enabled:true,publisherId:"nba-research-publisher",now:new Date().toISOString(),maxQuoteAgeMs:900000,maxAvailabilityAgeMs:900000,maxReceiptAgeMs:900000,maxEvidenceAgeMs:900000,consumedReceiptIds:new Set(),reviewerKeys:new Map([["key",{reviewerId:"reviewer",publicKey}]])}});
  if(!np.ok)throw Error(np.reason);
  const [data,subject,obs,key,bytes,sig,avail]=np.sql;
  await role(db,"vq_oddsmaker_verifier",()=>db.query("select private.oddsmaker_attest_nba_research($1,$2,$3,$4,decode($5,'base64'),decode($6,'base64'),$7)",[data,subject,obs,key,bytes.toString("base64"),sig.toString("base64"),avail]));
  await role(db,"vq_oddsmaker_intake_producer",()=>db.query("select private.oddsmaker_submit_pending($1)",[JSON.stringify({...serializeBoundPending(nm.pending),rawDraftId:n.id})]));
  const no=(await db.query<{name:string;evidence:Record<string,unknown>}>("select outcome name,evidence from private.oddsmaker_producer_draft_outcomes where draft_id=$1",[n.id])).rows[0];
  const nproof=prepareRawEnforcementProofs(nd,nm.pending,nm.reviews,sourcePolicy,proofRegistry,"OFFLINE_SYNTHETIC",no)[0];
  await role(db,"vq_oddsmaker_verifier",()=>db.query("select private.oddsmaker_link_nba_pending($1,$2,$3)",[n.id,rec.receiptId,JSON.stringify(nproof)]));
  const nbaRpc=(c:FixtureDb)=>c.query("select private.publish_nba_research_leg($1)",[JSON.stringify(n.payload)]);
  await db.exec("begin;set local role service_role");await nbaRpc(db);
  assert.equal(await count(observe,"public.nba_research_legs"),0);assert.equal(await count(observe,"private.oddsmaker_nba_consumption"),0);
  await other.exec("set role service_role");
  const nbaWaiting=nbaRpc(other).then(()=>({ok:true as const}),error=>({ok:false as const,error}));
  await waitForBlock(pb,pa);await db.exec("rollback");
  const nbaWon=await nbaWaiting;assert.equal(nbaWon.ok,true);
  await other.exec("reset role");
  assert.equal(await count(observe,"public.nba_research_legs"),1);assert.equal(await count(observe,"private.oddsmaker_nba_consumption"),1);
  await assert.rejects(role(db,"service_role",()=>nbaRpc(db)),/(duplicate key|ODDSMAKER_)/);
  assert.equal(await count(observe,"public.nba_research_legs"),1);assert.equal(await count(observe,"private.oddsmaker_nba_consumption"),1);
  // Actual authenticated official request path: ENFORCE lacks reviewed raw→final
  // materialization, so an unlinked request must roll back all legacy side effects.
  const official=await officialFixture(db);
  const beforeOfficial=await Promise.all(["public.official_picks","private.oddsmaker_exact_requests","private.publish_receipts","public.audit_events","private.push_deliveries","public.edge_releases"].map(t=>count(observe,t)));
  await assert.rejects(callOfficial(db,official.row,official.request),/ODDSMAKER_MISSING_PERMIT/);
  assert.deepEqual(await Promise.all(["public.official_picks","private.oddsmaker_exact_requests","private.publish_receipts","public.audit_events","private.push_deliveries","public.edge_releases"].map(t=>count(observe,t))),beforeOfficial);
  // OFF preserves existing same-request RPC replay. This is a compatibility test,
  // not approval to enable legacy publication or claim enforced official coverage.
  await db.exec("update private.oddsmaker_intake_policy set mode='OFF',version=3;update private.oddsmaker_nfl_policy set mode='OFF',version=3");
  await db.exec("begin;set local role fixture_admin");
  const call=(c:FixtureDb)=>c.query<{response:unknown}>("select private.publish('pick',$1,$2) response",[JSON.stringify(official.row),official.request]);
  const reply=await call(db);
  await other.exec("set role fixture_admin");
  const replay=call(other).then(value=>({ok:true as const,value}),error=>({ok:false as const,error}));
  await waitForBlock(pb,pa);
  await db.exec("commit");
  const replayed=await replay;assert.equal(replayed.ok,true);if(replayed.ok)assert.deepEqual(replayed.value.rows,reply.rows);
  await other.exec("reset role");
  assert.equal(await count(observe,"public.official_picks"),beforeOfficial[0]+1);
  assert.equal(await count(observe,"private.publish_receipts"),beforeOfficial[2]+1);
  assert.equal(await count(observe,"private.oddsmaker_exact_requests"),beforeOfficial[1]);
  // Separately approved synthetic-only one-event mock-HTTP pilot using real PG17
  // operator/observer sessions. The actual provider is never called.
  await db.exec(readFileSync(new URL("../scripts/operations/oddsmaker-shadow-budget.sql",import.meta.url),"utf8"));
  await db.exec(readFileSync(new URL("../scripts/operations/oddsmaker-protected-shadow-runner.sql",import.meta.url),"utf8"));
  await db.exec("update private.oddsmaker_intake_policy set mode='SHADOW',version=4");
  const freshNba=await nbaRawFixture(db,"fanduel");
  const markerId=randomUUID(),approvalId=randomUUID(),expiry=new Date(Date.now()+10*60_000).toISOString(),issuedAt=new Date().toISOString();
  const originalBytes=Buffer.from(JSON.stringify(freshNba.observation)),sha=(v:Uint8Array|string)=>createHash("sha256").update(v).digest("hex");
  const pick=attestationPick(freshNba.payload,freshNba.s);
  const material:TrustedShadowMaterial={pick,rawDraftId:freshNba.id,sourceObservationId:freshNba.s.observationId,originalReceiptHash:sha(originalBytes),fixtureId:pick.fixtureId,subjectId:pick.subjectId,providerEventId:"a".repeat(32),athleteName:freshNba.s.athleteName,home:"Synthetic Home",away:"Synthetic Away",providerLine:pick.line,sourceBook:"fanduel",sourcePrice:pick.americanOdds,sourceStartsAt:pick.startsAt};
  const plan=boundShadowPlan([[material]]);
  const independent=generateKeyPairSync("ed25519"),owner=generateKeyPairSync("ed25519");
  const manifest={version:"oddsmaker-shadow-material/v1" as const,execution:"OFFLINE_SYNTHETIC" as const,principal:"independent-fixture",material,issuedAt,expiresAt:expiry};
  const approval={version:"oddsmaker-shadow-owner/v1" as const,principal:"owner-fixture",approvalId,environmentId:markerId,database:"oddsmaker_fixture" as const,execution:"OFFLINE_SYNTHETIC" as const,operatorSession:"oddsmaker_fixture_owner",observerSession:"oddsmaker_fixture_owner",policyVersion:4,manifestHash:sha(manifestBytes(manifest)),scopeHash:protectedScopeHash(material),issuedAt,expiresAt:expiry,maxCredits:1 as const};
  await db.query("insert into private.oddsmaker_shadow_environment values(true,$1,'DISPOSABLE_SHADOW_ONLY')",[markerId]);
  await db.query("insert into private.oddsmaker_shadow_approvals(id,policy_version,execution,scope,scope_hash,expires_at) select $1,4,'OFFLINE_SYNTHETIC',$2::jsonb,encode(sha256(convert_to(($2::jsonb)::text,'UTF8')),'hex'),$3",[approvalId,JSON.stringify(plan),expiry]);
  const adapt=(c:FixtureDb)=>({query<T=Record<string,unknown>>(statement:string,params?:readonly unknown[]){return c.query<T>(statement,params?[...params]:undefined);}});
  await db.exec("set role vq_oddsmaker_shadow_operator");await other.exec("set role vq_oddsmaker_shadow_observer");
  let requests=0,stored=0;
  const result=await runProtectedShadowFixture({approval:{body:approval,signature:sign(null,approvalBytes(approval),owner.privateKey).toString("base64")},manifest:{body:manifest,signature:sign(null,manifestBytes(manifest),independent.privateKey).toString("base64")},originalBytes},{
   mode:"MOCK_ONLY",operator:adapt(db),observer:adapt(other),owner:{principal:"owner-fixture",publicKey:owner.publicKey},independent:{principal:"independent-fixture",publicKey:independent.publicKey},clock:()=>new Date().toISOString(),
   async resolveSecret(){assert.equal(await count(observe,"private.oddsmaker_shadow_reservations"),1);return "synthetic-fixture-only";},
   async fetchOnce(url,init){requests++;assert.equal(init.redirect,"error");const response=new Response(JSON.stringify({id:material.providerEventId,sport_key:"basketball_nba",home_team:material.home,away_team:material.away,commence_time:material.sourceStartsAt,bookmakers:[{key:"fanduel",markets:[{key:"player_rebounds_alternate",last_update:new Date().toISOString(),outcomes:[{name:"Over",description:material.athleteName,point:Number(material.providerLine),price:material.sourcePrice}]}]}]}),{headers:{"x-requests-last":"1","x-requests-used":"1","x-requests-remaining":"99"}});Object.defineProperty(response,"url",{value:url});return response;},
   async retainPrivate(r){stored++;assert(!r.redactedUrl.includes("synthetic-fixture-only"));assert.equal(sha(r.raw),r.sha256);return {sha256:r.sha256,retained:true};}
  });
  await db.exec("reset role");await other.exec("reset role");
  assert.equal(requests,1);assert.equal(stored,1);assert.equal(result.batch.publisherPermit,false);assert.equal(result.batch.receipts[0].disposition,"SHADOW_RECHECK");
  assert.equal(await count(observe,"private.oddsmaker_shadow_reservations"),1);
  // REAL identity gate only: no REAL authorization, no source request.
  // Native elevated fixture owner using SET ROLE cannot masquerade as the login.
  await db.exec("set role vq_oddsmaker_shadow_operator");
  await assert.rejects(verifyProtectedDatabaseIdentity(adapt(db),"REAL","vq_oddsmaker_shadow_operator","vq_oddsmaker_shadow_operator"),/DATABASE_ISOLATION/);
  await db.exec("reset role");
  // Ephemeral fixture logins are created only inside the disposable CI database.
  await db.exec("alter role vq_oddsmaker_shadow_operator login password 'disposable-shadow-role-only';alter role vq_oddsmaker_shadow_observer login password 'disposable-shadow-role-only'");
  const dedicated=(user:string)=>new Client({host:"127.0.0.1",port:55439,database:"oddsmaker_fixture",user,password:"disposable-shadow-role-only",ssl:false,connectionTimeoutMillis:5000,query_timeout:15000});
  const opLogin=dedicated("vq_oddsmaker_shadow_operator"),obLogin=dedicated("vq_oddsmaker_shadow_observer");
  await opLogin.connect();connected.push(opLogin);await obLogin.connect();connected.push(obLogin);
  const realOp=await verifyProtectedDatabaseIdentity(adapt(dbFor(opLogin)),"REAL","vq_oddsmaker_shadow_operator","vq_oddsmaker_shadow_operator");
  const realOb=await verifyProtectedDatabaseIdentity(adapt(dbFor(obLogin)),"REAL","vq_oddsmaker_shadow_observer","vq_oddsmaker_shadow_observer");
  assert.notEqual(realOp.pid,realOb.pid);
  await db.exec("create role fixture_shadow_escape nologin;grant fixture_shadow_escape to vq_oddsmaker_shadow_operator with inherit false, set true");
  await assert.rejects(verifyProtectedDatabaseIdentity(adapt(dbFor(opLogin)),"REAL","vq_oddsmaker_shadow_operator","vq_oddsmaker_shadow_operator"),/DATABASE_ISOLATION/);
  await db.exec("revoke fixture_shadow_escape from vq_oddsmaker_shadow_operator");
  assert.equal(requests,1);assert.equal(stored,1);
  // Actual disposable PG17 two-phase ledger with distinct signed approvals,
  // synthetic mock HTTP only, no source credential and no REAL execution.
  await db.exec(readFileSync(new URL("../scripts/operations/oddsmaker-two-step-shadow.sql",import.meta.url),"utf8"));
  const pairId=randomUUID(),baseId=randomUUID(),pairExpiry=new Date(Date.now()+10*60_000).toISOString(),baseIssued=new Date().toISOString();
  const {originalReceiptHash:_,...baseMaterial}=material;
  const baseManifest={version:"oddsmaker-shadow-baseline-material/v1" as const,execution:"OFFLINE_SYNTHETIC" as const,principal:"independent-fixture",material:baseMaterial,normalizedObservationHash:sha(originalBytes),issuedAt:baseIssued,expiresAt:pairExpiry};
  const baseApproval={...approval,version:"oddsmaker-shadow-baseline-owner/v1" as const,pilotId:pairId,approvalId:baseId,operatorSession:"vq_oddsmaker_shadow_operator",observerSession:"vq_oddsmaker_shadow_observer",manifestHash:sha(baselineManifestBytes(baseManifest)),scopeHash:baselineScopeHash(baseManifest),issuedAt:baseIssued,expiresAt:pairExpiry};
  const seedApproval=async(id:string,scope:unknown)=>db.query("insert into private.oddsmaker_shadow_approvals(id,policy_version,execution,scope,scope_hash,expires_at) select $1,4,'OFFLINE_SYNTHETIC',$2::jsonb,encode(sha256(convert_to(($2::jsonb)::text,'UTF8')),'hex'),$3",[id,JSON.stringify(scope),pairExpiry]);
  await seedApproval(baseId,baselineScope(baseManifest));
  await db.query("insert into private.oddsmaker_two_step_pilots(id,baseline_approval_id,expires_at) values($1,$2,$3)",[pairId,baseId,pairExpiry]);
  let pairRequests=0,pairStored=0,pairRaw:Uint8Array|null=null;
  const pairResult=await runProtectedTwoStep({
   baseline:{approval:{body:baseApproval,signature:sign(null,baselineApprovalBytes(baseApproval),owner.privateKey).toString("base64")},manifest:{body:baseManifest,signature:sign(null,baselineManifestBytes(baseManifest),independent.privateKey).toString("base64")},normalizedObservationBytes:originalBytes},
   runtime:{mode:"MOCK_ONLY",operator:adapt(dbFor(opLogin)),observer:adapt(dbFor(obLogin)),owner:{principal:"owner-fixture",publicKey:owner.publicKey},independent:{principal:"independent-fixture",publicKey:independent.publicKey},clock:()=>new Date().toISOString(),
    async resolveSecret(){return "synthetic-fixture-only";},
    async fetchOnce(url,init){pairRequests++;assert.equal(init.redirect,"error");const response=new Response(JSON.stringify({id:material.providerEventId,sport_key:"basketball_nba",home_team:material.home,away_team:material.away,commence_time:material.sourceStartsAt,bookmakers:[{key:"fanduel",markets:[{key:"player_rebounds_alternate",last_update:new Date().toISOString(),outcomes:[{name:"Over",description:material.athleteName,point:Number(material.providerLine),price:material.sourcePrice}]}]}]}),{headers:{"x-requests-last":"1","x-requests-used":String(pairRequests),"x-requests-remaining":String(100-pairRequests)}});Object.defineProperty(response,"url",{value:url});return response;},
    async retainPrivate(r){pairStored++;pairRaw=Uint8Array.from(r.raw);return {sha256:sha(r.raw),retained:true};}},
   async awaitRecheck(notice){
    if(pairRaw===null)throw Error("MISSING_PRIVATE_READBACK");
    const bytes=pairRaw as Uint8Array;assert.equal(sha(bytes),notice.baselineReceiptHash);assert.equal(pairRequests,1);
    const reMaterial={...material,originalReceiptHash:notice.baselineReceiptHash},at=new Date().toISOString(),reId=randomUUID();
    const reManifest={...manifest,material:reMaterial,issuedAt:at,expiresAt:pairExpiry};
    const reApproval={...approval,pilotId:pairId,approvalId:reId,operatorSession:"vq_oddsmaker_shadow_operator",observerSession:"vq_oddsmaker_shadow_observer",manifestHash:sha(manifestBytes(reManifest)),scopeHash:protectedScopeHash(reMaterial),issuedAt:at,expiresAt:pairExpiry};
    await db.query("insert into private.oddsmaker_two_step_baseline_receipts(pilot_id,raw_sha256,matched) values($1,$2,true)",[pairId,notice.baselineReceiptHash]);
    await seedApproval(reId,boundShadowPlan([[reMaterial]]));await db.query("insert into private.oddsmaker_two_step_rechecks values($1,$2)",[pairId,reId]);
    return {approval:{body:reApproval,signature:sign(null,approvalBytes(reApproval),owner.privateKey).toString("base64")},manifest:{body:reManifest,signature:sign(null,manifestBytes(reManifest),independent.privateKey).toString("base64")},originalBytes:bytes};
   }
  });
  assert.equal(pairResult.outcome,"SHADOW_RECHECK");assert.equal(pairResult.publisherPermit,false);assert.equal(pairResult.creditsReserved,2);assert.equal(pairRequests,2);assert.equal(pairStored,2);
  assert.equal((await db.query<{n:number}>("select sum(r.credits)::int n from private.oddsmaker_shadow_reservations r where r.approval_id=$1 or r.approval_id=(select approval_id from private.oddsmaker_two_step_rechecks where pilot_id=$2)",[baseId,pairId])).rows[0].n,2);
 }finally{
  await Promise.allSettled(connected.map(c=>c.end()));
 }
});

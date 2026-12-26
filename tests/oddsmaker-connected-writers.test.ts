import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateKeyPairSync, sign, createHash, randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { fingerprint, receiptBytes, type Receipt } from "../src/lib/oddsmaker-receipt.ts";
import { nflReviewPick, planNflPublication, batchAuthorizationBytes,type Input,type Snapshot,type ReviewContext,type BatchAuthorization } from "../src/lib/oddsmaker-nfl-rehearsal.ts";
import { serializeBoundPending,prepareBoundProof } from "../src/lib/oddsmaker-bound-intake.ts";
import { pendingDigest,sourceProofBytes,type Pending,type ReviewProof,type SourcePolicy } from "../src/lib/oddsmaker-intake.ts";
import { attestationPick,prepareNbaResearchAttestation,type TrustedNbaSnapshot } from "../src/lib/oddsmaker-nba-attestation.ts";
import type { NbaResearchPayload } from "../src/lib/oddsmaker-nba-rehearsal.ts";
import { prepareNflDatabaseReview,type Source } from "../src/lib/oddsmaker-nfl-db-attestation.ts";
const gate=readFileSync(new URL("../scripts/operations/oddsmaker-nfl-gate.sql",import.meta.url),"utf8");
const {publicKey,privateKey}=generateKeyPairSync("ed25519");
const fp=createHash("sha256").update(publicKey.export({type:"spki",format:"der"})).digest("hex");
const schema=readFileSync(new URL("./sql/oddsmaker-actual-nfl-chain.sql",import.meta.url),"utf8");
const nbaGate=readFileSync(new URL("../scripts/operations/oddsmaker-nba-research-gate.sql",import.meta.url),"utf8");
const nbaExisting=readFileSync(new URL("../supabase/migrations/20261020020000_nba_research_board_quotes.sql",import.meta.url),"utf8");
const intakeSql=readFileSync(new URL("../scripts/operations/oddsmaker-private-intake.sql",import.meta.url),"utf8");
const linkSql=readFileSync(new URL("../scripts/operations/oddsmaker-bound-intake.sql",import.meta.url),"utf8");
const replaySql=readFileSync(new URL("../scripts/operations/oddsmaker-exact-request-replay.sql",import.meta.url),"utf8");
async function fixture(db:PGlite,verdicts:Receipt["verdict"][],title="Synthetic mixed subset"){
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
async function register(db:PGlite,p:unknown){
 await db.exec("set role vq_oddsmaker_nfl_verifier");
 try{await db.query("select private.oddsmaker_nfl_register($1)",[JSON.stringify(p)]);}finally{await db.exec("reset role");}
}
async function insert(db:PGlite,p:unknown,suffix=""){
 await db.query("insert into public.candidate_releases(stage_id,title,candidates,expires_at,publication_key) select stage_id,title,candidates,expires_at,publication_key from jsonb_populate_record(null::public.candidate_releases,$1) "+suffix,[JSON.stringify(p)]);
}
async function count(db:PGlite,t:string){return Number((await db.query<{n:number}>("select count(*)::int n from "+t)).rows[0].n);}

async function officialFixture(db:PGlite,extra=false){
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
async function callOfficial(db:PGlite,row:unknown,request:string,role="fixture_admin"){
 await db.exec("set role "+role);
 try{return (await db.query<{response:unknown}>("select private.publish('pick',$1,$2) response",[JSON.stringify(row),request])).rows[0].response;}
 finally{await db.exec("reset role");}
}

async function boot(db:PGlite){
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
 await db.exec(nbaExisting);await db.exec(nbaGate);await db.exec(gate);await db.exec(intakeSql);await db.exec(linkSql);await db.exec(replaySql);
 await db.query("insert into private.oddsmaker_nfl_keys values('key','reviewer',$1,null)",[fp]);
 await db.query("insert into private.oddsmaker_nba_keys values('key','reviewer',$1,null)",[fp]);
}
async function role<T>(db:PGlite,name:string,fn:()=>Promise<T>){await db.exec("set role "+name);try{return await fn()}finally{await db.exec("reset role")}}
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
async function submitBound(db:PGlite,p:Pending){
 return role(db,"vq_oddsmaker_intake_producer",()=>db.query("select private.oddsmaker_submit_pending($1)",[JSON.stringify(serializeBoundPending(p))]));
}
function nflPending(input:Input):Pending{
 const picks=input.legs.map((_,i)=>nflReviewPick(input,i));
 const submitted=Math.min(...input.legs.map(l=>Date.parse(l.receipt!.reviewedAt)))-1000;
 return {id:randomUUID(),kind:input.kind,publisher:"fixture-publisher",payload:JSON.parse(JSON.stringify(input.kind==="candidate_releases"?input.release:input.official)),picks,submittedAt:new Date(submitted).toISOString()};
}
async function linkNfl(db:PGlite,input:Input,prepared:ReturnType<typeof prepareNflDatabaseReview>){
 const p=nflPending(input);await submitBound(db,p);
 const proofs=input.legs.map((leg,i)=>makeLink(p,p.picks[i],leg.receipt!));
 await role(db,"vq_oddsmaker_nfl_verifier",()=>db.query("select private.oddsmaker_link_nfl_pending($1,$2,$3)",[p.id,prepared.review_id,JSON.stringify(proofs)]));
 return p;
}

test("actual connected NFL pending-to-writer, replay conflict and rollback",async()=>{
 const db=new PGlite();try{
 await boot(db);
 await db.exec("insert into public.push_subscriptions values(gen_random_uuid(),gen_random_uuid())");
 const legacy=await officialFixture(db);await callOfficial(db,legacy.row,legacy.request);
 assert.equal(await count(db,"private.oddsmaker_exact_requests"),0);
 await db.exec("update private.oddsmaker_nfl_policy set mode='ENFORCE',version=2;update private.oddsmaker_intake_policy set mode='ENFORCE',version=2");
 await assert.rejects(callOfficial(db,legacy.row,legacy.request),/ODDSMAKER_LEGACY_REQUEST_UNBOUND/);
 const baselineAudit=await count(db,"public.audit_events");
 const f=await officialFixture(db);await register(db,f.prepared);
 await assert.rejects(callOfficial(db,f.row,f.request),/ODDSMAKER_PENDING_LINK_MISSING/);
 assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),0);
 assert.equal(await count(db,"private.oddsmaker_exact_requests"),0);
 assert.equal(await count(db,"public.audit_events"),baselineAudit);
 const pending=await linkNfl(db,f.input,f.prepared);
 const first=await callOfficial(db,f.row,f.request);
 assert.deepEqual(await callOfficial(db,f.row,f.request),first);
 await assert.rejects(callOfficial(db,{...f.row,why_like:"Changed R-01"},f.request),/ODDSMAKER_REQUEST_REPLAY_MISMATCH/);
 await assert.rejects(callOfficial(db,f.row,f.request,"fixture_admin2"),/ODDSMAKER_REQUEST_REPLAY_MISMATCH/);
 await assert.rejects(role(db,"fixture_admin",()=>db.query("select private.publish('analysis',$1,$2)",[JSON.stringify(f.row),f.request])),/ODDSMAKER_REQUEST_REPLAY_MISMATCH/);
 assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),1);
 assert.equal(await count(db,"private.oddsmaker_exact_requests"),1);
 assert.equal(await count(db,"private.push_deliveries"),2);
 const mixed=await fixture(db,["SUPPORT","HOLD","CHALLENGE"]);await register(db,mixed.prepared);
 await assert.rejects(insert(db,mixed.prepared.output),/ODDSMAKER_PENDING_LINK_MISSING/);
 await linkNfl(db,mixed.input,mixed.prepared);
 await assert.rejects(insert(db,mixed.input.release),/query returned no rows|ODDSMAKER/);
 await insert(db,mixed.prepared.output);
 assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),2);
 const withheld=await fixture(db,["HOLD","CHALLENGE"]);await register(db,withheld.prepared);
 const heldPending=nflPending(withheld.input);await submitBound(db,heldPending);
 await role(db,"vq_oddsmaker_intake_auditor",()=>db.query("select private.oddsmaker_record_hold($1,'fixture-timeout','TIMEOUT',array['MARKET'])",[heldPending.id]));
 await assert.rejects(insert(db,withheld.input.release),/query returned no rows|ODDSMAKER/);
 assert.equal(await count(db,"private.oddsmaker_intake_audit"),1);
 // A delayed producer timestamp must not sort behind a permanent reader high watermark.
 const late=await fixture(db,["SUPPORT"]),latePending=nflPending(late.input);
 const later=await fixture(db,["SUPPORT"]),laterPending=nflPending(later.input);
 await submitBound(db,laterPending);
 const page1=await role(db,"vq_oddsmaker_intake_reader",()=>db.query<{id:string}>("select * from private.oddsmaker_read_unresolved_pending(1)"));
 assert.equal(page1.rows[0].id,laterPending.id);
 await role(db,"vq_oddsmaker_intake_auditor",()=>db.query("select private.oddsmaker_record_hold($1,'fixture-later-hold','MISSING_SOURCE',array['MARKET'])",[laterPending.id]));
 await submitBound(db,{...latePending,submittedAt:"2020-01-01T00:00:00.000Z"});
 const page2=await role(db,"vq_oddsmaker_intake_reader",()=>db.query<{id:string}>("select * from private.oddsmaker_read_unresolved_pending(1)"));
 assert.equal(page2.rows[0].id,latePending.id);
 await assert.rejects(role(db,"vq_oddsmaker_intake_reader",()=>db.query("select * from private.oddsmaker_read_pending_after(1,null,null)")),/permission denied/);
 assert.equal((await db.query<{n:number}>("select jsonb_array_length(full_picks)::int n from private.oddsmaker_pending where id=$1",[pending.id])).rows[0].n,1);
 const extra=await officialFixture(db,true);await register(db,extra.prepared);await linkNfl(db,extra.input,extra.prepared);
 await assert.rejects(callOfficial(db,extra.row,extra.request),/NFL_SELECTION_GATE_BLOCKED/);
 assert.equal(await count(db,"private.oddsmaker_exact_requests"),1);
 assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),2);
 const rolled=await fixture(db,["SUPPORT"]);await register(db,rolled.prepared);await linkNfl(db,rolled.input,rolled.prepared);
 await db.exec("update private.oddsmaker_intake_policy set mode='OFF',version=3");
 await assert.rejects(insert(db,rolled.prepared.output),/ODDSMAKER_PENDING_LINK_STALE/);
 await db.exec("update private.oddsmaker_nfl_policy set mode='OFF',version=3");
 const rollback=await fixture(db,["SUPPORT"]);await insert(db,rollback.input.release);
 assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),2);
 await db.exec("update private.oddsmaker_intake_policy set mode='ENFORCE',version=4");
 await assert.rejects(db.exec("update private.oddsmaker_intake_policy set mode='ENFORCE',version=2"),/ODDSMAKER_INTAKE_POLICY_VERSION/);
 const mismatch=await fixture(db,["SUPPORT"]);
 await assert.rejects(insert(db,mismatch.input.release),/ODDSMAKER_BOUND_GATE_NOT_ENFORCING/);
 assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),2);
 }finally{await db.close();}
});
test("actual NBA RPC requires exact pending and proof linkage, no receipt or row without it",async()=>{
 const db=new PGlite();try{
 await boot(db);
 await db.exec("update private.oddsmaker_nba_policy set mode='ENFORCE',policy_version=policy_version+1;update private.oddsmaker_intake_policy set mode='ENFORCE',version=2");
 const t=Date.now(),stamp=(d:number)=>new Date(t+d).toISOString();
 const s:TrustedNbaSnapshot={observationId:randomUUID(),fixtureId:randomUUID(),subjectId:"fixture-athlete",athleteName:"Synthetic NBA",market:"player_rebounds",book:"fixture-book",line:"11.5",americanOdds:-170,side:"Over",period:"full",quoteObservedAt:stamp(-60000),startsAt:stamp(3600000),availabilityVerifiedAt:stamp(-50000),availabilityConfirmed:true,observationFingerprint:"a".repeat(64)};
 const payload:NbaResearchPayload={observation_id:s.observationId,player:s.athleteName,market:s.market,book:s.book,odds:-170,line:"11.5",history:Array.from({length:5},(_,i)=>({date:stamp(-(i+2)*86400000).slice(0,10),value:14+i})),why:"Synthetic",risk:"Synthetic",sources:["https://example.test/research"]};
 await db.query("insert into public.nba_games values($1,2,false,$2,'STATUS_SCHEDULED')",[s.fixtureId,s.startsAt]);
 await db.query("insert into public.nba_observations values($1,$2,'prop',$3,$3,$4,$5)",[s.observationId,s.fixtureId,s.quoteObservedAt,JSON.stringify({market:s.market,book:s.book,outcomes:[{name:"Over",description:s.athleteName,point:11.5,price:-170}]}),s.observationFingerprint]);
 const pick=attestationPick(payload,s),body:Omit<Receipt,"signature">={receiptId:randomUUID(),fingerprint:fingerprint(pick),reviewerId:"reviewer",keyId:"key",verdict:"SUPPORT",reasoning:"Synthetic review",evidence:[
 {role:"MARKET",url:"https://example.test/market",retrievedAt:stamp(-40000),sha256:"a".repeat(64)},
 {role:"AVAILABILITY",url:"https://example.test/active",retrievedAt:stamp(-40000),sha256:"b".repeat(64)},
 {role:"MATCHUP",url:"https://example.test/matchup",retrievedAt:stamp(-40000),sha256:"c".repeat(64)}],reviewedAt:stamp(-30000),expiresAt:stamp(200000)};
 const receipt={...body,signature:sign(null,receiptBytes(body),privateKey).toString("base64")};
 const prepared=prepareNbaResearchAttestation({payload,original:s,latest:s,receipt,trustedContext:{enabled:true,publisherId:"nba-research-publisher",now:stamp(0),maxQuoteAgeMs:900000,maxAvailabilityAgeMs:900000,maxReceiptAgeMs:900000,maxEvidenceAgeMs:900000,consumedReceiptIds:new Set(),reviewerKeys:new Map([["key",{reviewerId:"reviewer",publicKey}]])}});
 if(!prepared.ok)throw Error(prepared.reason);assert.equal(prepared.ok,true);
 const [data,subject,obs,key,bytes,sig,avail]=prepared.sql;
 await role(db,"vq_oddsmaker_verifier",()=>db.query("select private.oddsmaker_attest_nba_research($1,$2,$3,$4,decode($5,'base64'),decode($6,'base64'),$7)",[data,subject,obs,key,bytes.toString("base64"),sig.toString("base64"),avail]));
 const rpc=()=>role(db,"service_role",()=>db.query("select private.publish_nba_research_leg($1)",[JSON.stringify(payload)]));
 await assert.rejects(rpc(),/ODDSMAKER_PENDING_LINK_MISSING/);
 assert.equal(await count(db,"private.oddsmaker_nba_consumption"),0);
 const pending:Pending={id:randomUUID(),kind:"nba_research_legs",publisher:"fixture-publisher",payload:JSON.parse(JSON.stringify(payload)),picks:[pick],submittedAt:stamp(-35000)};
 await submitBound(db,pending);
 const proof=makeLink(pending,pick,receipt);
 await role(db,"vq_oddsmaker_verifier",()=>db.query("select private.oddsmaker_link_nba_pending($1,$2,$3)",[pending.id,receipt.receiptId,JSON.stringify(proof)]));
 await rpc();assert.equal(await count(db,"private.oddsmaker_nba_consumption"),1);assert.equal(await count(db,"public.nba_research_legs"),1);
 }finally{await db.close();}
});

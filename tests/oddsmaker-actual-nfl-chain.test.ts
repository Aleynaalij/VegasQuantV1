import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateKeyPairSync, sign, createHash, randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { fingerprint, receiptBytes, type Receipt } from "../src/lib/oddsmaker-receipt.ts";
import { nflReviewPick, planNflPublication, batchAuthorizationBytes,type Input,type Snapshot,type ReviewContext,type BatchAuthorization } from "../src/lib/oddsmaker-nfl-rehearsal.ts";
import { prepareNflDatabaseReview,type Source } from "../src/lib/oddsmaker-nfl-db-attestation.ts";
const gate=readFileSync(new URL("../scripts/operations/oddsmaker-nfl-gate.sql",import.meta.url),"utf8");
const {publicKey,privateKey}=generateKeyPairSync("ed25519");
const fp=createHash("sha256").update(publicKey.export({type:"spki",format:"der"})).digest("hex");
const schema=readFileSync(new URL("./sql/oddsmaker-actual-nfl-chain.sql",import.meta.url),"utf8");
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

test("actual NFL research-board trigger chain and reviewed exact subset, no unauthorized effects",async()=>{
 const db=new PGlite();try{
 await db.exec(schema);await db.exec(gate);
 await db.query("insert into private.oddsmaker_nfl_keys values('key','reviewer',$1,null)",[fp]);
 const off=await fixture(db,["SUPPORT"]);
 await insert(db,off.input.release);
 assert.equal(await count(db,"private.research_identities"),1);
 assert.equal(await count(db,"private.nfl_selection_gate_decisions"),1);
 await db.exec("update private.oddsmaker_nfl_policy set mode='ENFORCE',version=2");
 const mixed=await fixture(db,["SUPPORT","HOLD","CHALLENGE"]);
 assert.equal(mixed.prepared.outcome,"READY");
 await db.exec("set role service_role");
 await assert.rejects(insert(db,mixed.prepared.output),/query returned no rows|ODDSMAKER/);
 await db.exec("reset role");
 assert.equal(await count(db,"private.research_identities"),1);
 assert.equal(await count(db,"private.nfl_selection_gate_decisions"),1);
 await register(db,mixed.prepared);
 await assert.rejects(insert(db,mixed.input.release),/query returned no rows|ODDSMAKER/);
 assert.equal(await count(db,"private.research_identities"),1);
 await insert(db,mixed.prepared.output);
 assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),1);
 assert.equal(await count(db,"private.nfl_selection_gate_decisions"),2);
 assert.equal(await count(db,"private.research_identities"),2);
 assert.equal(await count(db,"public.candidate_releases"),2);
 await assert.rejects(insert(db,mixed.prepared.output,"on conflict do nothing"),/ODDSMAKER_EXISTING_PUBLICATION/);
 assert.equal(await count(db,"private.research_identities"),2);
 const held=await fixture(db,["HOLD","CHALLENGE"]);await register(db,held.prepared);
 assert.equal(held.prepared.outcome,"ALL_HELD");
 await assert.rejects(insert(db,held.input.release),/query returned no rows|ODDSMAKER/);
 assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),1);
 assert.equal(await count(db,"private.research_identities"),2);
 assert.equal(await count(db,"private.push_deliveries"),0);
 }finally{await db.close();}
});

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
test("actual private.publish RPC, existing NFL/Bible/edge/audit/outbox and request replay; unreviewed edge extras roll back",async()=>{
 const db=new PGlite();try{
 await db.exec(schema);await db.exec(gate);
 await db.query("insert into private.oddsmaker_nfl_keys values('key','reviewer',$1,null)",[fp]);
 await db.exec("insert into public.push_subscriptions values(gen_random_uuid(),gen_random_uuid())");
 await db.exec("update private.oddsmaker_nfl_policy set mode='ENFORCE',version=2");
 const f=await officialFixture(db);
 await assert.rejects(callOfficial(db,f.row,f.request,"service_role"),/permission denied/);
 await assert.rejects(callOfficial(db,f.row,f.request),/query returned no rows|ODDSMAKER/);
 assert.equal(await count(db,"private.nfl_selection_gate_decisions"),0);
 assert.equal(await count(db,"public.audit_events"),0);
 assert.equal(await count(db,"private.push_deliveries"),0);
 await register(db,f.prepared);
 await assert.rejects(callOfficial(db,{...f.row,odds:-190},f.request),/NFL_SELECTION_GATE_BLOCKED/);
 const first=await callOfficial(db,f.row,f.request);
 assert.deepEqual(await callOfficial(db,f.row,f.request),first);
 assert.equal(await count(db,"public.official_picks"),1);
 assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),1);
 assert.equal(await count(db,"public.edge_releases"),1);
 assert.equal(await count(db,"private.push_deliveries"),1);
 assert.equal(await count(db,"private.nfl_selection_gate_decisions"),1);
 assert.equal(await count(db,"private.publish_receipts"),1);
 const beforeAudit=await count(db,"public.audit_events");
 const extra=await officialFixture(db,true);await register(db,extra.prepared);
 await assert.rejects(callOfficial(db,extra.row,extra.request),/NFL_SELECTION_GATE_BLOCKED/);
 assert.equal(await count(db,"public.official_picks"),1);
 assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),1);
 assert.equal(await count(db,"private.nfl_selection_gate_decisions"),1);
 assert.equal(await count(db,"public.audit_events"),beforeAudit);
 assert.equal(await count(db,"private.push_deliveries"),1);
 assert.equal(await count(db,"private.publish_receipts"),1);
 }finally{await db.close();}
});

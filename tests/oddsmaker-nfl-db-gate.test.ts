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
const schema=`
set timezone='UTC';
create role anon; create role authenticated; create role service_role; create schema private;
create table public.games(id uuid primary key,sport text,kickoff timestamptz,kickoff_tbd boolean);
create table public.challenge_stages(id uuid primary key,game_id uuid references public.games);
create table public.source_observations(id uuid primary key,game_id uuid references public.games,kind text,observed_at timestamptz,recorded_at timestamptz,fingerprint text,payload jsonb);
create table public.analysis_versions(id uuid primary key,game_id uuid references public.games,sections jsonb);
create table public.candidate_releases(id uuid primary key default gen_random_uuid(),stage_id uuid,title text,candidates jsonb,expires_at timestamptz,created_at timestamptz default now(),publication_key text unique);
create table public.official_picks(id uuid primary key default gen_random_uuid(),game_id uuid,stage_id uuid unique,analysis_id uuid,market text,selection text,recommended_line numeric,direction text,odds numeric,book text,model_probability numeric,rule_ids text[],created_at timestamptz default now());
create table public.edge_releases(official_pick_id uuid primary key references public.official_picks,items jsonb);
create table public.fixture_outbox(entity_id uuid);
create table public.fixture_before(entity_id uuid);
create function private.mock_legacy_before() returns trigger language plpgsql security definer set search_path='' as $$ begin insert into public.fixture_before values(new.id); return new; end $$;
create function private.mock_after() returns trigger language plpgsql as $$ begin
 if tg_table_name='official_picks' then
 insert into public.edge_releases values(new.id,jsonb_build_array(jsonb_build_object('selection',new.selection,'odds',new.odds)));
 end if;
 insert into public.fixture_outbox values(new.id);
 if tg_table_name='candidate_releases' then if new.title='Force downstream rollback' then raise exception 'FIXTURE_WRITER_FAILURE'; end if; end if;
 return new; end $$;
create trigger legacy_before before insert on public.candidate_releases for each row execute function private.mock_legacy_before();
create trigger z_fixture_after after insert on public.candidate_releases for each row execute function private.mock_after();
create trigger z_fixture_after after insert on public.official_picks for each row execute function private.mock_after();
grant insert,select,truncate,trigger on public.candidate_releases,public.official_picks,public.edge_releases to service_role;
`;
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
  await db.query("insert into public.games values($1,'NFL',$2,false)",[game,snapshot.startsAt]);
  await db.query("insert into public.source_observations values($1,$2,'odds',$3,$3,$4,$5)",[observation,game,snapshot.quoteObservedAt,snapshot.observationFingerprint,JSON.stringify({book:"FanDuel",market:"player_rush_yds",outcomes:[{name:"Over",description:name,point:49.5,price:-170}]})]);
  const {rows}=await db.query<Source>("select to_jsonb(o) observation,to_jsonb(g) game from public.source_observations o join public.games g on g.id=o.game_id where o.id=$1",[observation]);
  sources.push(rows[0]);
 }
 const rows=snapshots.map(s=>({research:true,name:s.playerName,market:s.marketLabel,matchup:s.matchup,game_id:s.fixtureId,book:s.book,odds:s.americanOdds,quote:"FanDuel -170",quote_observed_at:s.quoteObservedAt,
 copy_text:s.playerName+" 50+ rushing yards",why:"Synthetic",risk:"Synthetic",analysis_kind:"RESEARCH_BOARD",pick_of_day:false,fun_play:false,sources:[],research_evidence:{cleared:5,sample:5}}));
 const stage=randomUUID();
 await db.query("insert into public.challenge_stages values($1,$2)",[stage,snapshots[0].fixtureId]);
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
test("NFL disposable SQL boundary: OFF, exact signed mixed subset, withholding, no-op, rollback, revocation, direct bypass",async()=>{
 const db=new PGlite();try{
 await db.exec(schema);await db.exec(gate);
 await db.query("insert into private.oddsmaker_nfl_keys values('key','reviewer',$1,null)",[fp]);
 const off=await fixture(db,["SUPPORT"]);
 await insert(db,off.input.release);assert.equal(await count(db,"public.fixture_outbox"),1);
 await db.exec("update private.oddsmaker_nfl_policy set mode='ENFORCE',version=2");
 const mixed=await fixture(db,["SUPPORT","HOLD","CHALLENGE"]);
 assert.equal(mixed.prepared.outcome,"READY");
 await db.exec("set role service_role");
 await assert.rejects(insert(db,mixed.prepared.output),/query returned no rows|ODDSMAKER/);
 await db.exec("reset role");
 await register(db,mixed.prepared);
 await assert.rejects(insert(db,mixed.input.release),/query returned no rows|ODDSMAKER/);
 await insert(db,mixed.prepared.output);
 assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),1);
 assert.equal(await count(db,"private.oddsmaker_nfl_receipts"),3);
 assert.equal(await count(db,"public.fixture_outbox"),2);
 await assert.rejects(insert(db,mixed.prepared.output,"on conflict do nothing"),/ODDSMAKER_EXISTING_PUBLICATION/);
 assert.equal(await count(db,"public.fixture_before"),2);
 // The nullable leaf must resolve the locked stage before sport classification,
 // even when the original physical key would have produced a no-op.
 const fallback={...mixed.input.release,candidates:mixed.input.release.candidates.map(row=>({...row,game_id:null}))};
 await assert.rejects(insert(db,fallback,"on conflict do nothing"),/ODDSMAKER_EXISTING_PUBLICATION/);
 await assert.rejects(insert(db,{...fallback,stage_id:randomUUID(),publication_key:randomUUID()}),/ODDSMAKER_UNKNOWN_STAGE_GAME/);
 await db.exec("begin isolation level repeatable read");
 try{
  await assert.rejects(insert(db,fallback,"on conflict do nothing"),/ODDSMAKER_UNSAFE_SNAPSHOT/);
 }finally{await db.exec("rollback");}
 await db.exec("begin isolation level serializable");
 try{
  await assert.rejects(insert(db,mixed.prepared.output,"on conflict do nothing"),/ODDSMAKER_UNSAFE_SNAPSHOT/);
 }finally{await db.exec("rollback");}
 assert.equal(await count(db,"public.fixture_before"),2);
 const held=await fixture(db,["HOLD","CHALLENGE"]);await register(db,held.prepared);
 assert.equal(held.prepared.outcome,"ALL_HELD");assert.equal(await count(db,"private.oddsmaker_nfl_reviews"),2);
 assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),1);
 await assert.rejects(insert(db,held.input.release),/query returned no rows|ODDSMAKER/);
 const fail=await fixture(db,["SUPPORT"],"Force downstream rollback");await register(db,fail.prepared);
 await assert.rejects(insert(db,fail.prepared.output),/FIXTURE_WRITER_FAILURE/);
 assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),1);
 assert.equal(await count(db,"public.fixture_outbox"),2);
 const revoke=await fixture(db,["SUPPORT"]);await register(db,revoke.prepared);
 await db.exec("update private.oddsmaker_nfl_keys set revoked_at=now() where key_id='key'");
 await assert.rejects(insert(db,revoke.prepared.output),/ODDSMAKER_BATCH_REVOKED/);
 await assert.rejects(db.exec("update private.oddsmaker_nfl_keys set revoked_at=null"),/ODDSMAKER_KEY_IMMUTABLE/);
 assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),1);
 }finally{await db.close();}
});

test("official signed row consumption precedes derived edge and outbox; altered or historical direct edge denied",async()=>{
 const db=new PGlite();try{
 await db.exec(schema);await db.exec(gate);
 await db.query("insert into private.oddsmaker_nfl_keys values('key','reviewer',$1,null)",[fp]);
 const seed=await fixture(db,["SUPPORT"]);
 const leg=seed.input.legs[0],old=leg.original,t=Date.now(),stamp=(n:number)=>new Date(t+n).toISOString();
 const source:Snapshot={...old,line:"49.5",side:"over",marketLabel:"Full game · Over 49.5 rushing yards",finalRuleIds:["fixture-rule"],
 selectionGate:{player_name:old.playerName,market:"Full game · Over 49.5 rushing yards",threshold:49.5,direction:"over",phase:"pregame",
 quote_observed_at:old.quoteObservedAt,copy_text:old.playerName+" Over 49.5 rushing yards",model_probability:0.7}};
 const analysis=randomUUID();
 await db.query("insert into public.analysis_versions values($1,$2,$3)",[analysis,old.fixtureId,JSON.stringify({selection_gate:source.selectionGate})]);
 const row={game_id:old.fixtureId,stage_id:seed.input.release.stage_id,analysis_id:analysis,market:"Player Prop",selection:old.playerName+" Over 49.5 rushing yards",
 recommended_line:49.5,direction:"over",odds:-170,book:"FanDuel",model_probability:70,rule_ids:["fixture-rule"]};
 const input:Extract<Input,{kind:"official_picks"}>={kind:"official_picks",official:row,legs:[{row,original:source,latest:{...source}}],reviewerAvailable:true};
 const ctx:ReviewContext={enabled:true,publisherId:"publisher",now:stamp(0),maxQuoteAgeMs:900000,maxReceiptAgeMs:900000,maxAvailabilityAgeMs:900000,maxEvidenceAgeMs:900000,reviewerKeys:new Map([["key",{reviewerId:"reviewer",publicKey}]])};
 const body:Omit<Receipt,"signature">={...leg.receipt!,receiptId:randomUUID(),fingerprint:fingerprint(nflReviewPick(input,0))};
 input.legs[0].receipt={...body,signature:sign(null,receiptBytes(body),privateKey).toString("base64")};
 const plan=planNflPublication(input,ctx);assert.equal(plan.state,"READY");
 const batch:Omit<BatchAuthorization,"signature">={id:randomUUID(),manifest:plan.manifest,reviewerId:"reviewer",keyId:"key",reviewedAt:stamp(-10000),expiresAt:stamp(200000)};
 const auth={...batch,signature:sign(null,batchAuthorizationBytes(batch),privateKey).toString("base64")};
 const sources=(await db.query<Source>("select to_jsonb(o) observation,to_jsonb(g) game,to_jsonb(a) analysis from public.source_observations o join public.games g on g.id=o.game_id join public.analysis_versions a on a.game_id=g.id where a.id=$1",[analysis])).rows;
 const prepared=prepareNflDatabaseReview(input,ctx,randomUUID(),sources,auth);
 assert.equal(prepared.outcome,"READY");
 await db.exec("update private.oddsmaker_nfl_policy set mode='ENFORCE',version=2");
 await register(db,prepared);
 const write=(p:unknown)=>db.query("insert into public.official_picks(game_id,stage_id,analysis_id,market,selection,recommended_line,direction,odds,book,model_probability,rule_ids) select game_id,stage_id,analysis_id,market,selection,recommended_line,direction,odds,book,model_probability,rule_ids from jsonb_populate_record(null::public.official_picks,$1)",[JSON.stringify(p)]);
 await assert.rejects(write({...row,odds:-190}),/query returned no rows|ODDSMAKER/);
 await write(row);
 assert.equal(await count(db,"public.edge_releases"),1);assert.equal(await count(db,"private.oddsmaker_nfl_consumption"),1);
 assert.equal(await count(db,"public.fixture_outbox"),1);
 }finally{await db.close();}
});

import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
const budget=readFileSync(new URL("../scripts/operations/oddsmaker-shadow-budget.sql",import.meta.url),"utf8");
const pair=readFileSync(new URL("../scripts/operations/oddsmaker-two-step-shadow.sql",import.meta.url),"utf8");
async function boot(db:PGlite){
 await db.exec("create schema private;create role anon;create role authenticated;create role service_role;create role vq_oddsmaker_intake_producer;create role vq_oddsmaker_intake_reader;create role vq_oddsmaker_intake_auditor;create role vq_oddsmaker_verifier;create role vq_oddsmaker_nfl_verifier;create role vq_oddsmaker_shadow_observer;create table private.oddsmaker_intake_policy(singleton boolean primary key,mode text,version bigint,raw_execution_scope text);insert into private.oddsmaker_intake_policy values(true,'SHADOW',1,'REAL');create function private.oddsmaker_intake_immutable() returns trigger language plpgsql as $$begin raise exception 'IMMUTABLE';end$$;");
 await db.exec(budget);await db.exec(pair);
}
const url="https://api.the-odds-api.com/v4/sports/basketball_nba/events/"+"a".repeat(32)+"/odds?bookmakers=fanduel%2Cdraftkings&markets=player_points_alternate";
const normalized="a".repeat(64),raw="b".repeat(64);
const candidate={candidateFingerprint:"c".repeat(64),rawDraftId:"d".repeat(64),sourceObservationId:"fixture",fixtureId:"f",subjectId:"s",price:-175,point:"11.5"};
const scope=(stage:"BASELINE"|"RECHECK",extra:Record<string,unknown>={})=>[{sport:"nba",eventId:"a".repeat(32),url,credits:1,candidates:[{...candidate,...extra,...(stage==="BASELINE"?{normalizedObservationHash:normalized}:{originalReceiptHash:raw})}]}];
async function approve(db:PGlite,id:string,p:unknown){await db.query("insert into private.oddsmaker_shadow_approvals(id,policy_version,execution,scope,scope_hash,expires_at) select $1,1,'REAL',$2::jsonb,encode(sha256(convert_to(($2::jsonb)::text,'UTF8')),'hex'),now()+interval '10 minutes'",[id,JSON.stringify(p)]);}
async function claim(db:PGlite,id:string,p:unknown){return (await db.query<{claim:string}>("select private.oddsmaker_claim_shadow($1,$2) claim",[id,JSON.stringify(p)])).rows[0].claim;}
async function reserve(db:PGlite,id:string,c:string){return db.query("select private.oddsmaker_reserve_shadow($1,$2,0,$3)",[id,c,url]);}
async function role<T>(db:PGlite,fn:()=>Promise<T>){await db.exec("set role vq_oddsmaker_shadow_operator");try{return await fn();}finally{await db.exec("reset role");}}
test("REAL policy SQL control (synthetic only): exact two-stage claim/reserve, no premature recheck, no third or changed leaf",async()=>{
 const db=new PGlite();try{
  await boot(db);const pilot=randomUUID(),b=randomUUID(),r=randomUUID(),extra=randomUUID();
  await approve(db,b,scope("BASELINE"));await approve(db,r,scope("RECHECK"));await approve(db,extra,scope("RECHECK"));
  await db.query("insert into private.oddsmaker_two_step_pilots(id,baseline_approval_id,expires_at) values($1,$2,now()+interval '15 minutes')",[pilot,b]);
  const bc=await role(db,()=>claim(db,b,scope("BASELINE"))),rc=await role(db,()=>claim(db,r,scope("RECHECK")));
  await assert.rejects(role(db,()=>reserve(db,r,rc)),/TWO_STEP_REQUIRED/);
  await role(db,()=>reserve(db,b,bc));
  await assert.rejects(role(db,()=>reserve(db,b,bc)),/ALREADY_RESERVED|TWO_STEP_CAP/);
  await db.query("insert into private.oddsmaker_two_step_baseline_receipts(pilot_id,raw_sha256,matched) values($1,$2,true)",[pilot,raw]);
  await db.query("insert into private.oddsmaker_two_step_rechecks values($1,$2)",[pilot,r]);
  await role(db,()=>reserve(db,r,rc));
  const ec=await role(db,()=>claim(db,extra,scope("RECHECK")));
  await assert.rejects(role(db,()=>reserve(db,extra,ec)),/TWO_STEP_REQUIRED/);
  await assert.rejects(role(db,()=>reserve(db,r,rc)),/ALREADY_RESERVED|TWO_STEP_CAP/);
  assert.deepEqual((await db.query("select count(*)::int n,sum(credits)::int credits from private.oddsmaker_shadow_reservations")).rows,[{n:2,credits:2}]);
  const p2=randomUUID(),b2=randomUUID(),r2=randomUUID(),changed=scope("RECHECK",{price:-200});
  await approve(db,b2,scope("BASELINE"));await approve(db,r2,changed);
  await db.query("insert into private.oddsmaker_two_step_pilots(id,baseline_approval_id,expires_at) values($1,$2,now()+interval '15 minutes')",[p2,b2]);
  const bc2=await role(db,()=>claim(db,b2,scope("BASELINE")));await role(db,()=>reserve(db,b2,bc2));
  await db.query("insert into private.oddsmaker_two_step_baseline_receipts(pilot_id,raw_sha256,matched) values($1,$2,true)",[p2,raw]);
  await db.query("insert into private.oddsmaker_two_step_rechecks values($1,$2)",[p2,r2]);
  const rc2=await role(db,()=>claim(db,r2,changed));await assert.rejects(role(db,()=>reserve(db,r2,rc2)),/TWO_STEP_RESERVATION_SCOPE/);
 }finally{await db.close();}
});

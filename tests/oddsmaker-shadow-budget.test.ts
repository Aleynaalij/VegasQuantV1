import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {boundShadowPlan,runApprovedShadowPilot,type TrustedShadowMaterial,type CommittedBudgetSql,type StrictShadowTransport} from "../scripts/oddsmaker/approved-shadow-pilot.ts";
const script=readFileSync(new URL("../scripts/operations/oddsmaker-shadow-budget.sql",import.meta.url),"utf8");
const now="2026-12-26T20:00:00.000Z",start="2026-12-26T21:00:00.000Z";
function material(sport:"nba"|"nfl",market:string):TrustedShadowMaterial{
 const fixtureId=sport+"-fixture",subjectId=sport+"-subject";
 return {pick:{candidateId:randomUUID(),sport,fixtureId,subjectId,market,period:"full",side:"over",line:"11.5",book:"fanduel",americanOdds:-175,quoteObservedAt:now,availabilityVerifiedAt:now,startsAt:start},
 rawDraftId:"a".repeat(64),sourceObservationId:randomUUID(),originalReceiptHash:"b".repeat(64),fixtureId,subjectId,providerEventId:(sport==="nba"?"c":"d").repeat(32),athleteName:"Synthetic Athlete",home:"Synthetic Home",away:"Synthetic Away",providerLine:"11.5",sourceBook:"fanduel",sourcePrice:-175,sourceStartsAt:start};
}
async function boot(db:PGlite){
 await db.exec("create schema private;create role anon;create role authenticated;create role service_role;create role vq_oddsmaker_intake_producer;create role vq_oddsmaker_intake_reader;create role vq_oddsmaker_intake_auditor;create role vq_oddsmaker_verifier;create role vq_oddsmaker_nfl_verifier;create table private.oddsmaker_intake_policy(singleton boolean primary key,mode text,version bigint,raw_execution_scope text);insert into private.oddsmaker_intake_policy values(true,'SHADOW',1,'OFFLINE_SYNTHETIC');create function private.oddsmaker_intake_immutable() returns trigger language plpgsql as $$begin raise exception 'IMMUTABLE';end$$;");
 await db.exec(script);
}
async function approve(db:PGlite,id:string,scope:unknown){await db.query("insert into private.oddsmaker_shadow_approvals(id,policy_version,execution,scope,scope_hash,expires_at) select $1,1,'OFFLINE_SYNTHETIC',$2::jsonb,encode(sha256(convert_to(($2::jsonb)::text,'UTF8')),'hex'),now()+interval '1 hour'",[id,JSON.stringify(scope)]);}
const makeSql=(db:PGlite):CommittedBudgetSql=>({async queryCommitted<T>(q:string,p:readonly unknown[]){return db.query<T>(q,[...p]);}});
function groups(){return [["player_points","player_rebounds","player_assists","player_threes"].map(k=>material("nba",k)),["passing_yards","rushing_yards","receiving_yards","receptions"].map(k=>material("nfl",k))];}
test("two separate worker instances contend for one durable approval; exactly 2 calls/8 credits, no retries",async()=>{
 const db=new PGlite();try{
 await boot(db);const g=groups(),scope=boundShadowPlan(g),id=randomUUID();await approve(db,id,scope);
 const sql=makeSql(db),urls:string[]=[];
 const transport:StrictShadowTransport=async req=>{
  urls.push(req.url);assert.equal(req.method,"GET");assert.equal(req.retry,0);assert.equal(req.redirect,"error");
  return {status:503,body:new Uint8Array([123,125]),redirected:false,finalRedactedUrl:req.url};
 };
 await db.exec("set role vq_oddsmaker_shadow_operator");
 const result=await Promise.allSettled([runApprovedShadowPilot(sql,id,g,transport,()=>now),runApprovedShadowPilot(sql,id,g,transport,()=>now)]);
 await db.exec("reset role");
 assert.equal(result.filter(x=>x.status==="fulfilled").length,1);
 assert.match(String((result.find(x=>x.status==="rejected") as PromiseRejectedResult).reason),/ALREADY_CLAIMED/);
 const done=(result.find(x=>x.status==="fulfilled") as PromiseFulfilledResult<Awaited<ReturnType<typeof runApprovedShadowPilot>>>).value;
 assert.equal(done.creditsReserved,8);assert.equal(done.requestsAttempted,2);assert.equal(done.publisherPermit,false);assert(done.receipts.every(r=>r.disposition==="HOLD"));
 assert.equal(urls.length,2);
 const count=(await db.query<{n:number;credits:number}>("select count(*)::int n,sum(credits)::int credits from private.oddsmaker_shadow_reservations")).rows[0];assert.deepEqual(count,{n:2,credits:8});
 await db.exec("set role vq_oddsmaker_shadow_operator");
 await assert.rejects(runApprovedShadowPilot(sql,id,g,transport,()=>now),/ALREADY_CLAIMED/);
 await db.exec("reset role");assert.equal(urls.length,2);
 }finally{await db.close();}
});
test("changed original materialization, scope, role and redirects cannot dispatch additional requests",async()=>{
 const db=new PGlite();try{
 await boot(db);const g=groups(),scope=boundShadowPlan(g),id=randomUUID();await approve(db,id,scope);
 const sql=makeSql(db);let calls=0;
 const transport:StrictShadowTransport=async req=>{calls++;return {status:200,body:new Uint8Array([123,125]),redirected:true,finalRedactedUrl:req.url};};
 assert.throws(()=>boundShadowPlan([[{...g[0][0],subjectId:"wrong"}]]),/MATERIALIZATION/);
 assert.throws(()=>boundShadowPlan([[{...g[0][0],sourcePrice:-200}]]),/MATERIALIZATION/);
 await db.exec("set role service_role");await assert.rejects(runApprovedShadowPilot(sql,id,g,transport,()=>now),/permission denied/);await db.exec("reset role");
 await db.exec("set role vq_oddsmaker_shadow_operator");
 await assert.rejects(runApprovedShadowPilot(sql,id,[[{...g[0][0],originalReceiptHash:"e".repeat(64)}],g[1]],transport,()=>now),/APPROVAL_MISMATCH/);
 assert.equal(calls,0);
 const result=await runApprovedShadowPilot(sql,id,g,transport,()=>now);
 assert.equal(result.publisherPermit,false);assert(result.receipts.every(x=>x.disposition==="HOLD"));assert.equal(calls,2);
 await assert.rejects(runApprovedShadowPilot(sql,id,g,transport,()=>now),/ALREADY_CLAIMED/);
 await db.exec("reset role");assert.equal(calls,2);
 const ledger=(await db.query<{credits:number}>("select sum(credits)::int credits from private.oddsmaker_shadow_reservations")).rows[0];assert.equal(ledger.credits,8);
 }finally{await db.close();}
});

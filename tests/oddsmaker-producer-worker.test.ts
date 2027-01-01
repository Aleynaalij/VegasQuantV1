import test from "node:test";
import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {fileURLToPath} from "node:url";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {dispatchResearchBoardRelease,FixtureDraftStore,reviewShadowBatch,type ResearchRelease} from "../scripts/oddsmaker/producer-worker.ts";
const root=fileURLToPath(new URL("..",import.meta.url));
const payload:ResearchRelease={stage_id:"fixture-stage",title:"Synthetic",candidates:[{synthetic:true}],expires_at:"2099-01-01T00:00:00Z",publication_key:"fixture-key"};
test("actual research-board entrypoint synthetic shadow with impossible live URL, no publication",async()=>{
 const {stdout}=await promisify(execFile)(process.execPath,["--import","tsx","scripts/research-board/run.ts","--oddsmaker-shadow-fixture=tests/fixtures/oddsmaker-shadow.json"],{cwd:root,env:{...process.env,SUPABASE_URL:"https://invalid.invalid",SUPABASE_SERVICE_ROLE_KEY:"synthetic-not-a-key",TSX_DISABLE_CACHE:"1"}});
 const line=stdout.trim().split("\n").at(-1)!;
 assert.deepEqual(JSON.parse(line),{reviewed:4,shadow_support:1,held:3,timeout:1,publication_attempts:0,synthetic_fixture:true,unresolved:0});
 await assert.rejects(promisify(execFile)(process.execPath,["--import","tsx","scripts/research-board/run.ts","--oddsmaker-mode=ENFORCE"],{cwd:root,env:{...process.env,SUPABASE_URL:"https://invalid.invalid",SUPABASE_SERVICE_ROLE_KEY:"synthetic-not-a-key",TSX_DISABLE_CACHE:"1"}}),/ODDSMAKER_LIVE_SHADOW_OR_ENFORCE_NOT_PROVISIONED/);
});
test("producer OFF preserves exact callback; shadow admission, bounded worker and timeout never call writer",async()=>{
 let calls=0;const writer=async()=>{calls++;return {error:null}};
 const off=await dispatchResearchBoardRelease("OFF",payload,null,writer);assert.deepEqual(off.result,{error:null});assert.equal(calls,1);
 const store=new FixtureDraftStore(),a=await dispatchResearchBoardRelease("SHADOW",payload,{scenario:"missing"},writer,store);
 const replay=await dispatchResearchBoardRelease("SHADOW",payload,{scenario:"missing"},writer,store);assert.equal(a.draft.id,replay.draft.id);
 await dispatchResearchBoardRelease("SHADOW",{...payload,publication_key:"fixture-late"},{scenario:"timeout"},writer,store);
 const first=await reviewShadowBatch(store,async()=>({status:"HOLD",reason:"MISSING_SOURCE"}),1,25);assert.equal(first.held,1);
 const second=await reviewShadowBatch(store,async(_d,_s)=>new Promise(resolve=>setTimeout(()=>resolve({status:"VERIFIED_SUPPORT",evidence:{synthetic:true}}),100)),1,5);
 assert.equal(second.timeout,1);assert.equal(second.publication_attempts,0);assert.equal(calls,1);
 assert.deepEqual(store.outcomes().map(x=>x.reason),["MISSING_SOURCE","TIMEOUT"]);
 assert.equal((await store.unresolved(100)).length,0);
});
test("durable raw draft roles, immutable outcome and unresolved queue reconcile late admission",async()=>{
 const db=new PGlite();try{
 await db.exec("create role anon;create role authenticated;create role service_role;create role vq_oddsmaker_nfl_verifier;create role vq_oddsmaker_verifier;create schema private;");
 await db.exec(readFileSync(new URL("../scripts/operations/oddsmaker-private-intake.sql",import.meta.url),"utf8"));
 await db.exec(readFileSync(new URL("../scripts/operations/oddsmaker-raw-producer-inbox.sql",import.meta.url),"utf8"));
 const submit=async(p:unknown)=>(await db.query<{id:string}>("select private.oddsmaker_admit_raw_draft($1,$2) id",[JSON.stringify(p),JSON.stringify({unverified:true})])).rows[0].id;
 await db.exec("set role vq_oddsmaker_intake_producer");assert.equal(await submit(payload),"OFF");await db.exec("reset role");
 await db.exec("update private.oddsmaker_intake_policy set mode='SHADOW',version=2");
 await db.exec("set role vq_oddsmaker_intake_producer");const id=await submit(payload);assert.equal(await submit(payload),id);
 await assert.rejects(db.exec("select private.oddsmaker_read_unresolved_drafts(1)"),/permission denied/);
 await db.exec("reset role;set role vq_oddsmaker_intake_reader;");
 assert.equal((await db.query("select * from private.oddsmaker_read_unresolved_drafts(1)")).rows.length,1);
 await db.exec("reset role;set role vq_oddsmaker_intake_auditor;");
 await db.query("select private.oddsmaker_record_raw_hold($1,'TIMEOUT')",[id]);
 await assert.rejects(db.query("select private.oddsmaker_record_raw_outcome($1,'SHADOW_SUPPORT','bad',$2)",[id,JSON.stringify({fake:true})]),/permission denied/);
 await db.exec("reset role;set role vq_oddsmaker_intake_producer;");
 const late=await submit({...payload,publication_key:"late",expires_at:"2020-01-01T00:00:00Z"});
 await db.exec("reset role;set role vq_oddsmaker_intake_reader;");
 assert.equal((await db.query<{draft_id:string}>("select * from private.oddsmaker_read_unresolved_drafts(1)")).rows[0].draft_id,late);
 await db.exec("reset role");await assert.rejects(db.exec("delete from private.oddsmaker_producer_draft_outcomes"),/ODDSMAKER_INTAKE_IMMUTABLE/);
 }finally{await db.close();}
});

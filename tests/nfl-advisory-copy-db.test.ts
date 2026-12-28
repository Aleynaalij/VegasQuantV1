import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
const sql=readFileSync(new URL("../scripts/operations/nfl-advisory-copy.sql",import.meta.url),"utf8");
const fixture="12345678-1234-1234-1234-123456789abc",observed="2026-12-26T20:00:00Z";
const record={version:"vq-nfl-advisory-copy/v1",sport:"nfl",publicationKey:"research-board-"+fixture+"-2026122620",ordinal:0,candidate:{game_id:fixture,name:"Synthetic Player",book:"FanDuel",odds:-175,quote_observed_at:observed},identity:{fixtureId:fixture,playerName:"Synthetic Player",book:"FanDuel",price:-175,observedAt:observed,subjectVerification:"NAME_ONLY"},classification:"NORMALIZED_STORED_REFERENCE_ONLY",independentMarketCorroboration:false,publisherPermit:false,disposition:"HOLD",reasons:["BOOK_QUOTE_STALE"],storedQuotes:[],evaluatedAt:observed};
type DB={exec(s:string):Promise<unknown>;query(s:string,p?:unknown[]):Promise<{rows:unknown[]}>;close():Promise<unknown>};
async function disposable():Promise<DB>{
 if(process.env.ODDSMAKER_NATIVE_ADVISORY_URL){
  const u=new URL(process.env.ODDSMAKER_NATIVE_ADVISORY_URL);
  if(u.hostname!=="127.0.0.1"||u.port!=="55440"||u.pathname!=="/oddsmaker_advisory_fixture"||u.username!=="oddsmaker_fixture_owner"||u.password!=="disposable-fixture-only")throw Error("NATIVE_FIXTURE_ONLY");
  const {Client}=await import("pg"),c=new Client({connectionString:u.href});await c.connect();
  const identity=(await c.query("select current_database() db,current_user role,current_setting('server_version_num') version")).rows[0];
  if(identity.db!=="oddsmaker_advisory_fixture"||identity.role!=="oddsmaker_fixture_owner"||!/^17\d{4}$/.test(identity.version)){await c.end();throw Error("NATIVE_FIXTURE_ONLY");}
  return {exec:s=>c.query(s),query:async(s,p)=>({rows:(await c.query(s,p)).rows}),close:()=>c.end()};
 }
 const db=new PGlite();return {exec:s=>db.exec(s),query:async(s,p)=>({rows:(await db.query(s,p)).rows}),close:()=>db.close()};
}
test("private advisory copy sink: exact candidate dedup, distinct candidate, no consumer read/write or approval",async()=>{
 const db=await disposable();try{
  await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin;");
  await db.exec(sql);
  await db.exec("set role service_role");
  const write=async(records:unknown[])=>((await db.query("select public.vq_record_nfl_advisory_copies($1::jsonb) result",[JSON.stringify(records)])).rows[0] as {result:unknown}).result;
  assert.deepEqual(await write([record]),{inserted:1,duplicates:0});
  assert.deepEqual(await write([{...record,evaluatedAt:"2026-12-26T20:01:00Z"}]),{inserted:0,duplicates:1});
  const changed={...record,identity:{...record.identity,price:-180},candidate:{...record.candidate,odds:-180},ordinal:1};
  assert.deepEqual(await write([changed]),{inserted:1,duplicates:0});
  await assert.rejects(write([{...record,publisherPermit:true}]),/ADVISORY_COPY_SCOPE/);
  await assert.rejects(db.query("select * from private.vq_nfl_advisory_copies"),/permission denied/);
  await db.exec("reset role;set role authenticated");
  await assert.rejects(write([record]),/permission denied/);
  await assert.rejects(db.query("select * from private.vq_nfl_advisory_copies"),/permission denied/);
  await db.exec("reset role;set role anon");await assert.rejects(write([record]),/permission denied/);
  await db.exec("reset role");
  const rows=(await db.query("select record->>'disposition' disposition,record->>'publisherPermit' permit from private.vq_nfl_advisory_copies order by ordinal")).rows;
  assert.deepEqual(rows,[{disposition:"HOLD",permit:"false"},{disposition:"HOLD",permit:"false"}]);
 }finally{await db.close();}
});

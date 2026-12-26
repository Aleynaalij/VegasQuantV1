import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash, generateKeyPairSync, sign, randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { attestationPick, prepareNbaResearchAttestation, type TrustedNbaSnapshot } from "../src/lib/oddsmaker-nba-attestation.ts";
import { fingerprint, receiptBytes, type Receipt, type Context } from "../src/lib/oddsmaker-receipt.ts";
import type { NbaResearchPayload } from "../src/lib/oddsmaker-nba-rehearsal.ts";

const existingSql=readFileSync(new URL("../supabase/migrations/20261020020000_nba_research_board_quotes.sql",import.meta.url),"utf8");
const gateSql=readFileSync(new URL("../scripts/operations/oddsmaker-nba-research-gate.sql",import.meta.url),"utf8");
const {publicKey,privateKey}=generateKeyPairSync("ed25519");
const keyFingerprint=createHash("sha256").update(publicKey.export({type:"spki",format:"der"})).digest("hex");
const stamp=(n:number)=>new Date(n).toISOString();
function fixture(t=Date.now(),gameId:string=randomUUID(),athlete="Fixture player",book="fixture-book",subjectId="athlete-1") {
 const snapshot:TrustedNbaSnapshot={observationId:randomUUID(),fixtureId:gameId,subjectId,
 athleteName:athlete,market:"player_rebounds",book,line:"11.5",americanOdds:-170,
 side:"Over",period:"full",quoteObservedAt:stamp(t-60000),startsAt:stamp(t+3600000),
 availabilityVerifiedAt:stamp(t-45000),availabilityConfirmed:true,observationFingerprint:createHash("sha256").update(randomUUID()).digest("hex")};
 const payload:NbaResearchPayload={observation_id:snapshot.observationId,player:athlete,market:snapshot.market,book,odds:-170,line:"11.5",
 history:Array.from({length:5},(_,i)=>({date:stamp(t-(i+2)*86400000).slice(0,10),value:14+i})),
 why:"Synthetic review only",risk:"Synthetic countercase",sources:["https://example.test/research"]};
 const context:Omit<Context,"latestFingerprint"|"availabilityConfirmed">={enabled:true,publisherId:"nba-research-publisher",now:stamp(t),
 maxAvailabilityAgeMs:900000,maxReceiptAgeMs:900000,maxQuoteAgeMs:900000,maxEvidenceAgeMs:900000,
 consumedReceiptIds:new Set(),reviewerKeys:new Map([["fixture-key",{reviewerId:"independent-fixture-reviewer",publicKey}]])};
 function signed(verdict:Receipt["verdict"]="SUPPORT"):Receipt {
  const body:Omit<Receipt,"signature">={receiptId:randomUUID(),fingerprint:fingerprint(attestationPick(payload,snapshot)),
   reviewerId:"independent-fixture-reviewer",keyId:"fixture-key",verdict,reasoning:"Synthetic independent review",
   evidence:[
    {role:"MARKET",url:"https://example.test/quote",retrievedAt:stamp(t-40000),sha256:"a".repeat(64)},
    {role:"AVAILABILITY",url:"https://example.test/availability",retrievedAt:stamp(t-40000),sha256:"b".repeat(64)},
    {role:"MATCHUP",url:"https://example.test/matchup",retrievedAt:stamp(t-40000),sha256:"c".repeat(64)}],
   reviewedAt:stamp(t-30000),expiresAt:stamp(t+300000)};
  return {...body,signature:sign(null,receiptBytes(body),privateKey).toString("base64")};
 }
 return {snapshot,payload,context,signed};
}
type Fixture=ReturnType<typeof fixture>;

test("independent attestation bridge rejects HOLD, tampering, unavailable and changed observation",()=>{
 const f=fixture(), input={payload:f.payload,original:f.snapshot,latest:f.snapshot,trustedContext:f.context,receipt:f.signed()};
 assert.equal(prepareNbaResearchAttestation(input).ok,true);
 for(const bad of [
 {...input,receipt:f.signed("HOLD")},{...input,receipt:{...input.receipt,reasoning:"tampered"}},
 {...input,latest:{...f.snapshot,availabilityConfirmed:false}},
 {...input,latest:{...f.snapshot,observationFingerprint:"0".repeat(64)}},
 {...input,trustedContext:{...f.context,enabled:undefined}},
 {...input,trustedContext:{...f.context,reviewerKeys:new Map()}}])
  assert.equal(prepareNbaResearchAttestation(bad).ok,false);
});

test("isolated real research RPC/table writer gate, role separation and atomic consumption",async()=>{
 const db=new PGlite();
 try {
 await db.exec(`
  create role anon; create role authenticated; create role service_role; create role vq_oddsmaker_verifier;
  create schema private;
  create table public.nba_games(id uuid primary key, season_type integer, tipoff_tbd boolean, tipoff timestamptz,status text);
  create table public.nba_observations(id uuid primary key,game_id uuid not null references public.nba_games(id),
   kind text,observed_at timestamptz,recorded_at timestamptz,payload jsonb,fingerprint text);
  create table public.nba_research_legs(id bigint generated always as identity primary key,
   game_id uuid not null,observation_id uuid not null,player text,market text,line numeric,book text,odds integer,
   quote_observed_at timestamptz,history jsonb,cleared integer,sample integer,median numeric,break_even numeric,
   edge_points numeric,why text,risk text,sources jsonb,published_at timestamptz not null default now(),expires_at timestamptz,
   unique(game_id,player,market));
  create view public.nba_research_results as select 'PENDING'::text as result from public.nba_research_legs;
  grant usage on schema private to service_role;
  grant select,insert,truncate,trigger on public.nba_research_legs to service_role;
 `);
 await db.exec(existingSql);
 await db.exec(gateSql);
 async function role(name:"service_role"|"vq_oddsmaker_verifier", fn:()=>Promise<unknown>) {
  await db.exec("set role "+name);
  try { return await fn(); } finally { await db.exec("reset role"); }
 }
 async function seed(f:Fixture, existingGame=false,recordedAt?:string) {
  const s=f.snapshot;
  if(!existingGame) await db.query("insert into public.nba_games values($1,2,false,$2,'STATUS_SCHEDULED')",[s.fixtureId,s.startsAt]);
  await db.query("insert into public.nba_observations values($1,$2,'prop',$3,$4,$5::jsonb,$6)",[s.observationId,s.fixtureId,s.quoteObservedAt,recordedAt??s.quoteObservedAt,
   JSON.stringify({market:s.market,book:s.book,outcomes:[{name:"Over",description:s.athleteName,point:11.5,price:-170}]}),s.observationFingerprint]);
 }
 async function rpc(f:Fixture) { return db.query("select private.publish_nba_research_leg($1::jsonb)",[JSON.stringify(f.payload)]); }
 async function attest(f:Fixture, receipt=f.signed()) {
  const p=prepareNbaResearchAttestation({payload:f.payload,original:f.snapshot,latest:f.snapshot,receipt,trustedContext:f.context});
  if(!p.ok) throw Error(p.reason);
  assert.equal(p.ok,true);
  const [payload,subject,observation,key,bytes,sig,avail]=p.sql;
  return db.query("select private.oddsmaker_attest_nba_research($1::jsonb,$2,$3,$4,decode($5,'base64'),decode($6,'base64'),$7::timestamptz)",
   [payload,subject,observation,key,bytes.toString("base64"),sig.toString("base64"),avail]);
 }
 async function counts(){const q=await db.query<{publications:number,consumed:number}>("select (select count(*)::int from public.nba_research_legs) publications,(select count(*)::int from private.oddsmaker_nba_consumption) consumed");return q.rows[0];}
 const baseline=fixture(); await seed(baseline);
 await role("service_role",()=>rpc(baseline)); assert.deepEqual(await counts(),{publications:1,consumed:0});
 assert.equal((await db.query<{allowed:boolean}>("select has_table_privilege('service_role','public.nba_research_legs','TRUNCATE') allowed")).rows[0].allowed,false);
 await db.query("insert into private.oddsmaker_nba_keys values('fixture-key','independent-fixture-reviewer',$1,null)",[keyFingerprint]);
 await db.exec("update private.oddsmaker_nba_policy set mode='ENFORCE',policy_version=policy_version+1");
 const a=fixture(); await seed(a);
 await assert.rejects(()=>role("service_role",()=>rpc(a)),/ODDSMAKER_MISSING_OR_AMBIGUOUS_PERMIT/);
 await assert.rejects(()=>role("service_role",()=>attest(a)),/permission denied/);
 await assert.rejects(()=>role("service_role",()=>db.exec("delete from private.oddsmaker_nba_policy")),/permission denied/);
 await assert.rejects(()=>role("service_role",()=>db.exec("truncate public.nba_research_legs")),/permission denied/);
 await assert.rejects(()=>role("vq_oddsmaker_verifier",()=>rpc(a)),/permission denied/);
 const exactExpected=(await db.query<{r:unknown}>("select private.oddsmaker_nba_expected($1::jsonb) r",[JSON.stringify(a.payload)])).rows[0].r;
 const cols="game_id,observation_id,player,market,line,book,odds,quote_observed_at,history,cleared,sample,median,break_even,edge_points,why,risk,sources,expires_at";
 await assert.rejects(()=>role("service_role",()=>db.query("insert into public.nba_research_legs("+cols+") select "+cols+" from jsonb_populate_record(null::public.nba_research_legs,$1::jsonb)",[JSON.stringify(exactExpected)])),/ODDSMAKER_MISSING_OR_AMBIGUOUS_PERMIT/);
 const aReceipt=a.signed(); await role("vq_oddsmaker_verifier",()=>attest(a,aReceipt));
 const existingId=(await db.query<{id:string}>("select id::text from public.nba_research_legs limit 1")).rows[0].id;
 await role("service_role",()=>db.query("insert into public.nba_research_legs(id,"+cols+") overriding system value select $2::bigint,"+cols+" from jsonb_populate_record(null::public.nba_research_legs,$1::jsonb) on conflict do nothing",[JSON.stringify(exactExpected),existingId]));
 assert.deepEqual(await counts(),{publications:1,consumed:0});

 // Direct SQL insertion cannot change a field even with another valid permit for the candidate.
 const wrong={...a.payload,why:"tampered"};
 await assert.rejects(()=>role("service_role",()=>db.query(
  "insert into public.nba_research_legs(game_id,observation_id,player,market,line,book,odds,why,expires_at) values($1,$2,$3,$4,11.5,$5,-170,$6,$7)",
 [a.snapshot.fixtureId,a.snapshot.observationId,a.payload.player,a.payload.market,a.payload.book,wrong.why,a.snapshot.startsAt])),
 /ODDSMAKER_MISSING_OR_AMBIGUOUS_PERMIT/);
 await db.exec("begin");
 await role("service_role",()=>rpc(a));
 assert.deepEqual(await counts(),{publications:2,consumed:1});
 await db.exec("rollback"); assert.deepEqual(await counts(),{publications:1,consumed:0});
 await role("service_role",()=>rpc(a)); assert.deepEqual(await counts(),{publications:2,consumed:1});
 // Existing original-identity UNIQUE constraint correctly rejects an exact duplicate
 // before AFTER INSERT is invoked. No new receipt consumed / publication inserted.
 await assert.rejects(()=>role("service_role",()=>rpc(a)),/duplicate key value violates unique constraint "nba_research_legs_game_id_player_market_key"/);
 assert.deepEqual(await counts(),{publications:2,consumed:1});

 // Stable original key is independent of bookmaker, display name and quote revision.
 const cross=fixture(Date.now(),a.snapshot.fixtureId,"Fixture player alias","other-book",a.snapshot.subjectId);
 // Existing game has same startsAt as original, use authoritative fixture start for signed snapshot.
 cross.snapshot.startsAt=a.snapshot.startsAt;
 await seed(cross,true);
 await role("vq_oddsmaker_verifier",()=>attest(cross));
 await assert.rejects(()=>role("service_role",()=>rpc(cross)),/unique constraint/);
 assert.deepEqual(await counts(),{publications:2,consumed:1});
 const revoke=fixture(); await seed(revoke); const rr=revoke.signed();
 await role("vq_oddsmaker_verifier",()=>attest(revoke,rr));
 await db.query("insert into private.oddsmaker_nba_revoked_receipts(receipt_id) values($1)",[rr.receiptId]);
 await assert.rejects(()=>role("service_role",()=>rpc(revoke)),/ODDSMAKER_MISSING_OR_AMBIGUOUS_PERMIT/);
 const stale=fixture(); await seed(stale); await role("vq_oddsmaker_verifier",()=>attest(stale));
 const newer=fixture(Date.now(),stale.snapshot.fixtureId,stale.payload.player,stale.payload.book,stale.snapshot.subjectId);
 await seed(newer,true,stamp(Date.now()-1000));
 await assert.rejects(()=>role("service_role",()=>rpc(stale)),/newer snapshot|ODDSMAKER_NEW_OR_CONFLICTING_QUOTE/i);
 // Policy version and exact policy snapshot are bound to the permit, not a caller hint.
 const oldPolicy=fixture();await seed(oldPolicy); await role("vq_oddsmaker_verifier",()=>attest(oldPolicy));
 await assert.rejects(()=>db.exec("update private.oddsmaker_nba_policy set max_market_evidence_seconds=600"),/ODDSMAKER_POLICY_VERSION_STEP/);
 await db.exec("update private.oddsmaker_nba_policy set max_market_evidence_seconds=600,policy_version=policy_version+1");
 await assert.rejects(()=>role("service_role",()=>rpc(oldPolicy)),/ODDSMAKER_POLICY_VERSION_CHANGED/);
 // Short role-specific source TTL expires before receipt/quote expiry. Keep the actual clock;
 // wait only in disposable test; do not mutate immutable permits or sleep in production.
 await db.exec("update private.oddsmaker_nba_policy set max_matchup_evidence_seconds=5,policy_version=policy_version+1");
 const aged=fixture();await seed(aged);
 const now=Date.now(), prior=aged.signed(), {signature:_oldSignature,...body}=prior;
 body.reviewedAt=stamp(now-100);
 body.evidence=body.evidence.map(e=>e.role==="MATCHUP"?{...e,retrievedAt:stamp(now-200)}:e);
 aged.context.now=stamp(now);
 const expiring={...body,signature:sign(null,receiptBytes(body),privateKey).toString("base64")};
 await role("vq_oddsmaker_verifier",()=>attest(aged,expiring));
 await new Promise(resolve=>setTimeout(resolve,5300));
 await assert.rejects(()=>role("service_role",()=>rpc(aged)),/ODDSMAKER_MISSING_OR_AMBIGUOUS_PERMIT|ODDSMAKER_STALE_RECEIPT/);
 await db.exec("update private.oddsmaker_nba_policy set max_matchup_evidence_seconds=3600,policy_version=policy_version+1");
 // Deliberate single-row writer scope: an unconsumed sibling of a multi-row insert is
 // conservatively treated like an unreconciled legacy row, so the entire batch rolls back.
 const m1=fixture(Date.now(),randomUUID(),"Fixture A","book-a","subject-a");
 const m2=fixture(Date.now(),m1.snapshot.fixtureId,"Fixture B","book-b","subject-b");
 m2.snapshot.startsAt=m1.snapshot.startsAt;
 await seed(m1);await seed(m2,true);
 await role("vq_oddsmaker_verifier",()=>attest(m1));await role("vq_oddsmaker_verifier",()=>attest(m2));
 const multi=(await db.query<{r:unknown}>("select private.oddsmaker_nba_expected($1::jsonb) r union all select private.oddsmaker_nba_expected($2::jsonb)",[JSON.stringify(m1.payload),JSON.stringify(m2.payload)])).rows.map(x=>x.r);
 await assert.rejects(()=>role("service_role",()=>db.query("insert into public.nba_research_legs("+cols+") select "+cols+" from jsonb_populate_recordset(null::public.nba_research_legs,$1::jsonb)",[JSON.stringify(multi)])),/ODDSMAKER_LEGACY_IDENTITY_UNRECONCILED/);
 assert.deepEqual(await counts(),{publications:2,consumed:1});
 const revokedKey=fixture(); await seed(revokedKey); await role("vq_oddsmaker_verifier",()=>attest(revokedKey));
 await assert.rejects(()=>db.exec("update private.oddsmaker_nba_keys set key_fingerprint='"+"f".repeat(64)+"'"),/ODDSMAKER_KEY_IMMUTABLE/);
 await assert.rejects(()=>db.exec("delete from private.oddsmaker_nba_permits"),/ODDSMAKER_IMMUTABLE_LEDGER/);
 await db.exec("update private.oddsmaker_nba_keys set revoked_at=now()");
 await assert.rejects(()=>db.exec("update private.oddsmaker_nba_keys set revoked_at=null"),/ODDSMAKER_KEY_IMMUTABLE/);
 await assert.rejects(()=>role("service_role",()=>rpc(revokedKey)),/ODDSMAKER_REVIEWER_REVOKED/);
 await db.exec("delete from private.oddsmaker_nba_policy");
 await assert.rejects(()=>role("service_role",()=>rpc(fixture())),/Unknown prop observation/); // source guard stays intact
 const noPolicy=fixture();await seed(noPolicy);
 await assert.rejects(()=>role("service_role",()=>rpc(noPolicy)),/ODDSMAKER_POLICY_NOT_VERIFIED/);
 assert.deepEqual(await counts(),{publications:2,consumed:1});
 } finally { await db.close(); }
});

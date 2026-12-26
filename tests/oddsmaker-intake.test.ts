import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {fingerprint,type Pick} from "../src/lib/oddsmaker-receipt.ts";
import {pendingDigest,sourceProofBytes,verifySourceProof,withheldAudit,type Pending,type ReviewProof,type SourceEvidence,type SourcePolicy} from "../src/lib/oddsmaker-intake.ts";
const {publicKey,privateKey}=generateKeyPairSync("ed25519");
const now=Date.now(),stamp=(delta:number)=>new Date(now+delta).toISOString();
const pick:Pick={sport:"nba",fixtureId:"synthetic-game",subjectId:"synthetic-athlete",candidateId:"synthetic-candidate",market:"player_rebounds",period:"full",side:"Over",line:"11.5",book:"Synthetic",americanOdds:-170,quoteObservedAt:stamp(-60000),startsAt:stamp(3600000),availabilityVerifiedAt:stamp(-50000)};
const pending:Pending={id:"synthetic-pending",kind:"nba_research_legs",publisher:"fixture-publisher",payload:{synthetic:true},picks:[pick],submittedAt:stamp(-45000)};
const policy:SourcePolicy={version:"fixture-v1",maxAgeMs:{MARKET:120000,AVAILABILITY:90000,MATCHUP:600000},maxReviewAgeMs:120000};
const registry=new Map([["key",{principal:"independent-fixture",key:publicKey,revoked:false}]]);
const evidence:SourceEvidence[]=[
 {role:"MARKET",url:"https://example.test/market",sourceId:"quote",recordId:"quote-1",sourceObservedAt:stamp(-60000),retrievedAt:stamp(-40000),sha256:"a".repeat(64),upstreamReceiptSha256:"1".repeat(64)},
 {role:"AVAILABILITY",url:"https://example.test/availability",sourceId:"team",recordId:"active-1",sourceObservedAt:stamp(-50000),retrievedAt:stamp(-40000),sha256:"b".repeat(64),upstreamReceiptSha256:"2".repeat(64)},
 {role:"MATCHUP",url:"https://example.test/matchup",sourceId:"stats",recordId:"history-1",sourceObservedAt:stamp(-300000),retrievedAt:stamp(-40000),sha256:"c".repeat(64),upstreamReceiptSha256:"3".repeat(64)}];
const signProof=(patch:Partial<Omit<ReviewProof,"signature">>={}):ReviewProof=>{
 const body:Omit<ReviewProof,"signature">={receiptId:"fixture-receipt",pendingHash:pendingDigest(pending),pickFingerprint:fingerprint(pick),reviewerId:"independent-fixture",keyId:"key",decision:"SUPPORT",reviewedAt:stamp(-30000),expiresAt:stamp(60000),policyVersion:policy.version,evidence,...patch};
 return {...body,signature:sign(null,sourceProofBytes(body),privateKey).toString("base64")};
};
test("source-observed time and upstream original receipt bound with role-specific expiry, fail closed",()=>{
 const p=signProof(),accepted=verifySourceProof(pending,pick,p,policy,stamp(0),registry);
 assert.equal(accepted.allow,true);assert.equal(accepted.effectiveExpiresAt,stamp(40000));
 const tampered={...p,evidence:p.evidence.map((e,i)=>i===1?{...e,upstreamReceiptSha256:"4".repeat(64)}:e)};
 assert.equal(verifySourceProof(pending,pick,tampered,policy,stamp(0),registry).allow,false);
 const stale=signProof({evidence:evidence.map((e,i)=>i===1?{...e,sourceObservedAt:stamp(-100000)}:e)});
 assert.equal(verifySourceProof(pending,pick,stale,policy,stamp(0),registry).allow,false);
 assert.equal(verifySourceProof(pending,pick,p,policy,stamp(40000),registry).allow,false);
 assert.equal(verifySourceProof({...pending,payload:{changed:true}},pick,p,policy,stamp(0),registry).allow,false);
 assert.equal(verifySourceProof(pending,pick,signProof({decision:"CHALLENGE"}),policy,stamp(0),registry).allow,false);
 const hold=withheldAudit(pending,"TIMEOUT",stamp(0),["MARKET"]);assert.equal(hold.publicationAllowed,false);assert.equal(hold.outcome,"HOLD");
});
test("private pending intake OFF, SHADOW queue, producer/reader/auditor separation and immutable missing-evidence HOLD",async()=>{
 const db=new PGlite();try{
 await db.exec("create role anon;create role authenticated;create role service_role;create schema private;");
 await db.exec(readFileSync(new URL("../scripts/operations/oddsmaker-private-intake.sql",import.meta.url),"utf8"));
 const p={id:pending.id,kind:pending.kind,publisher:pending.publisher,payload:pending.payload,pendingHash:pendingDigest(pending),pickFingerprints:[fingerprint(pick)],submittedAt:pending.submittedAt};
 const submit=async(value:unknown)=>(await db.query<{status:string}>("select private.oddsmaker_submit_pending($1) status",[JSON.stringify(value)])).rows[0].status;
 await db.exec("set role vq_oddsmaker_intake_producer");assert.equal(await submit(p),"OFF");await db.exec("reset role");
 await db.exec("update private.oddsmaker_intake_policy set mode='SHADOW',version=2");
 await db.exec("set role vq_oddsmaker_intake_producer");assert.equal(await submit(p),"QUEUED");
 assert.equal(await submit(p),"EXACT_REPLAY");
 await assert.rejects(submit({...p,payload:{changed:true}}),/ODDSMAKER_PENDING_REWRITE/);
 await assert.rejects(db.exec("select private.oddsmaker_read_pending(1)"),/permission denied/);
 await db.exec("reset role;set role vq_oddsmaker_intake_reader;");
 assert.equal((await db.query("select * from private.oddsmaker_read_pending(1)")).rows.length,1);
 await assert.rejects(submit(p),/permission denied/);
 await db.exec("reset role;set role vq_oddsmaker_intake_auditor;");
 await db.query("select private.oddsmaker_record_hold($1,'hold-1','MISSING_SOURCE',array['MARKET'])",[p.id]);
 await assert.rejects(submit(p),/permission denied/);
 await db.exec("reset role");
 assert.equal((await db.query("select outcome from private.oddsmaker_intake_audit")).rows.length,1);
 await assert.rejects(db.exec("delete from private.oddsmaker_intake_audit"),/ODDSMAKER_INTAKE_IMMUTABLE/);
 }finally{await db.close();}
});

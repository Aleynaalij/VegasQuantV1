import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { assess, fingerprint, receiptBytes, rehearse, type Context, type Pick, type Receipt } from "../src/lib/oddsmaker-receipt.ts";
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const pick: Pick = { candidateId:"test-candidate", sport:"nba", fixtureId:"fixture-1", subjectId:"athlete-1", market:"rebounds", period:"full", side:"over", line:"11.5", book:"fixture-book", americanOdds:-110, quoteObservedAt:"2026-12-26T16:40:00Z", startsAt:"2026-12-26T18:00:00Z", availabilityVerifiedAt:"2026-12-26T16:42:00Z" };
const context: Context = { enabled:true, publisherId:"publisher", now:"2026-12-26T16:50:00Z", maxQuoteAgeMs:900000, maxReceiptAgeMs:900000, maxAvailabilityAgeMs:900000, maxEvidenceAgeMs:900000, availabilityConfirmed:true, latestFingerprint:fingerprint(pick), reviewerKeys:new Map([["key", { reviewerId:"reviewer", publicKey }]]), consumedReceiptIds:new Set() };
function receipt(changes: Partial<Omit<Receipt,"signature">> = {}): Receipt {
  const body: Omit<Receipt,"signature"> = { receiptId:"receipt-1", fingerprint:fingerprint(pick), reviewerId:"reviewer", keyId:"key", verdict:"SUPPORT", reasoning:"Synthetic evidence only", evidence:[{ role:"MARKET", url:"https://example.com/one", retrievedAt:"2026-12-26T16:43:00Z", sha256:"a".repeat(64) }, { role:"AVAILABILITY", url:"https://example.org/two", retrievedAt:"2026-12-26T16:43:00Z", sha256:"b".repeat(64) },{role:"MATCHUP",url:"https://example.net/three",retrievedAt:"2026-12-26T16:43:00Z",sha256:"c".repeat(64)}], reviewedAt:"2026-12-26T16:45:00Z", expiresAt:"2026-12-26T17:00:00Z", ...changes };
  return { ...body, signature:sign(null, receiptBytes(body), privateKey).toString("base64") };
}
test("explicit-off unchanged baseline, unknown config and enabled missing receipt fail", () => {
  assert.deepEqual(assess(pick, undefined, {...context, enabled:false}), {allow:true,mode:"DISABLED"});
  assert.deepEqual(assess(pick,undefined,{...context,enabled:undefined}), {allow:false,reason:"INVALID_MODE"});
  assert.deepEqual(assess(pick, undefined, context), {allow:false,reason:"MISSING_RECEIPT"});
});
test("valid independent signed exact receipt", () => assert.deepEqual(assess(pick,receipt(),context), {allow:true,mode:"REVIEWED",receiptId:"receipt-1"}));
test("line, price, market, fixture or subject change invalidates receipt", () => {
  for (const changed of [{...pick,line:"12.5"},{...pick,americanOdds:-120},{...pick,market:"points"},{...pick,fixtureId:"other"},{...pick,subjectId:"other"}])
    assert.deepEqual(assess(changed,receipt(),{...context,latestFingerprint:fingerprint(changed)}), {allow:false,reason:"RECEIPT_MISMATCH"});
  assert.deepEqual(assess(pick,receipt(),{...context,latestFingerprint:"other"}), {allow:false,reason:"CANDIDATE_CHANGED"});
});
test("dissent cannot issue pass or be rewritten", () => {
  for(const verdict of ["HOLD","CHALLENGE"] as const) assert.deepEqual(assess(pick,receipt({verdict}),context),{allow:false,reason:verdict});
  assert.deepEqual(assess(pick,{...receipt({verdict:"HOLD"}),verdict:"SUPPORT"},context),{allow:false,reason:"BAD_SIGNATURE"});
});
test("stale receipt, stale price, unverified availability, or game start blocks", () => {
  assert.deepEqual(assess(pick,receipt({expiresAt:"2026-12-26T16:49:00Z"}),context),{allow:false,reason:"STALE_REVIEW"});
  assert.deepEqual(assess(pick,receipt(),{...context,maxQuoteAgeMs:1}),{allow:false,reason:"CLOSED_OR_STALE_QUOTE"});
  assert.deepEqual(assess(pick,receipt(),{...context,availabilityConfirmed:false}),{allow:false,reason:"AVAILABILITY_UNKNOWN"});
  assert.deepEqual(assess(pick,receipt(),{...context,now:pick.startsAt}),{allow:false,reason:"CLOSED_OR_STALE_QUOTE"});
});
test("untrusted signer and same publisher block; no override bypass", () => {
  assert.deepEqual(assess(pick,receipt(),{...context,publisherId:"reviewer"}),{allow:false,reason:"UNTRUSTED_REVIEWER"});
  assert.deepEqual(assess(pick,receipt(),{...context,reviewerKeys:new Map()}),{allow:false,reason:"UNTRUSTED_REVIEWER"});
  assert.deepEqual(assess(pick,receipt({verdict:"HOLD"}),{...context,...{override:true}}),{allow:false,reason:"HOLD"});
});
test("repeated receipt fails in fixture batch and trusted consumed ledger", () => {
  assert.deepEqual(rehearse([{pick,receipt:receipt(),context},{pick,receipt:receipt(),context}]), [{allow:true,mode:"REVIEWED",receiptId:"receipt-1"},{allow:false,reason:"RECEIPT_CONSUMED"}]);
  assert.deepEqual(assess(pick,receipt(),{...context,consumedReceiptIds:new Set(["receipt-1"])}),{allow:false,reason:"RECEIPT_CONSUMED"});
});
test("future evidence and malformed or duplicate evidence are rejected", () => {
  const r=receipt(); const evidence=r.evidence.map(e=>({...e,retrievedAt:"2026-12-26T16:46:00Z"}));
  assert.deepEqual(assess(pick,receipt({evidence}),context),{allow:false,reason:"FUTURE_SOURCE"});
  assert.throws(()=>receipt({evidence:[r.evidence[0],r.evidence[0],r.evidence[2]]}));
  assert.throws(()=>receipt({evidence:[r.evidence[0],{...r.evidence[1],url:r.evidence[0].url+"#section"},r.evidence[2]]}));
  assert.throws(()=>receipt({evidence:[r.evidence[0],{...r.evidence[1],sha256:r.evidence[0].sha256},r.evidence[2]]}));
  assert.deepEqual(assess(pick,{...r,evidence:[]},context),{allow:false,reason:"MALFORMED_INPUT"});
});

test("same cryptographic key cannot be aliased to another reviewer principal; stale evidence denied",()=>{
 const r=receipt();
 assert.deepEqual(assess(pick,r,{...context,reviewerKeys:new Map([["key",{reviewerId:"reviewer",publicKey}],["alias",{reviewerId:"publisher",publicKey}]])}),{allow:false,reason:"ALIASED_REVIEWER_KEY"});
 assert.deepEqual(assess(pick,r,{...context,maxEvidenceAgeMs:1}),{allow:false,reason:"STALE_SOURCE"});
});

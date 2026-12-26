import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { fingerprint, receiptBytes, type Context, type Receipt } from "../src/lib/oddsmaker-receipt.ts";
import { mapNbaResearchFixture, NbaOddsmakerRehearsal, type NbaResearchPayload, type NbaFixtureSnapshot } from "../src/lib/oddsmaker-nba-rehearsal.ts";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const source: NbaFixtureSnapshot = { observationId:"synthetic-observation", fixtureId:"synthetic-portland-washington",
  subjectId:"synthetic-athlete", athleteName:"Synthetic Player", market:"player_rebounds",
  book:"fixture-book", line:"11.5", americanOdds:-170, side:"Over", period:"full",
  quoteObservedAt:"2026-12-26T16:40:00Z", startsAt:"2026-12-26T18:00:00Z",
  availabilityVerifiedAt:"2026-12-26T16:42:00Z", availabilityConfirmed:true };
const payload: NbaResearchPayload = { observation_id:source.observationId, player:source.athleteName,
  market:source.market, book:source.book, odds:source.americanOdds, line:source.line,
  history:Array.from({length:5},(_,i)=>({date:"2026-12-2"+i,value:12+i})), why:"Synthetic fixture only",
  risk:"Synthetic countercase", sources:["https://example.com/fixture"] };
const context: Omit<Context,"latestFingerprint"|"availabilityConfirmed"|"consumedReceiptIds"> = {
  enabled:true,publisherId:"fixture-publisher",now:"2026-12-26T16:50:00Z",maxQuoteAgeMs:900000,
  maxAvailabilityAgeMs:900000,maxReceiptAgeMs:900000,maxEvidenceAgeMs:900000,reviewerKeys:new Map([["fixture-key",{reviewerId:"fixture-reviewer",publicKey}]]) };
function signed(p = payload, s = source, verdict: Receipt["verdict"] = "SUPPORT"): Receipt {
  const body: Omit<Receipt,"signature"> = {receiptId:"fixture-receipt",fingerprint:fingerprint(mapNbaResearchFixture(p,s)),
    reviewerId:"fixture-reviewer",keyId:"fixture-key",verdict,reasoning:"Synthetic independent evaluation",
    evidence:[{role:"MARKET",url:"https://example.com/fixture1",retrievedAt:"2026-12-26T16:43:00Z",sha256:"a".repeat(64)},
      {role:"AVAILABILITY",url:"https://example.org/fixture2",retrievedAt:"2026-12-26T16:43:00Z",sha256:"b".repeat(64)},{role:"MATCHUP",url:"https://example.net/fixture3",retrievedAt:"2026-12-26T16:43:00Z",sha256:"c".repeat(64)}],
    reviewedAt:"2026-12-26T16:45:00Z",expiresAt:"2026-12-26T17:00:00Z"};
  return {...body,signature:sign(null,receiptBytes(body),privateKey).toString("base64")};
}
const good={payload,source,latest:{...source},context,receipt:signed()};
test("signed NBA RPC-shape candidate reaches exact mock publication once",()=>{
  const store=new NbaOddsmakerRehearsal();
  const first=store.publish(good);
  assert.equal(first.published,true);
  assert.deepEqual(store.publish(good),{...first,replay:true});
  assert.deepEqual(store.counts(),{published:1,consumed:1,mockPublisherCalls:1});
});
test("missing/dissenting/forged/expired receipt never calls writer",()=>{
  const store=new NbaOddsmakerRehearsal();
  for(const receipt of [undefined,signed(payload,source,"HOLD"),signed(payload,source,"CHALLENGE"),{...signed(),verdict:"HOLD" as const},{...signed(),expiresAt:"2026-12-26T16:49:00Z"}])
    assert.equal(store.publish({...good,receipt}).published,false);
  assert.deepEqual(store.counts(),{published:0,consumed:0,mockPublisherCalls:0});
});
test("changed actual quote/athlete/current availability blocks writer before dispatch",()=>{
  const store=new NbaOddsmakerRehearsal();
  for(const latest of [{...source,line:"12.5"},{...source,americanOdds:-190},
    {...source,subjectId:"other"}, {...source,availabilityConfirmed:false},{...source,observationId:"new"}])
    assert.equal(store.publish({...good,latest}).published,false);
  assert.deepEqual(store.counts(),{published:0,consumed:0,mockPublisherCalls:0});
});
test("changed rationale/history and source binding invalidates signed payload",()=>{
  const store=new NbaOddsmakerRehearsal();
  for(const changed of [{...payload,why:"different"}, {...payload,history:payload.history.slice().reverse()},
    {...payload,risk:"different"},{...payload,sources:["https://example.org/changed"]}])
    assert.deepEqual(store.publish({...good,payload:changed}),{published:false,reason:"RECEIPT_MISMATCH"});
  assert.deepEqual(store.counts(),{published:0,consumed:0,mockPublisherCalls:0});
});
test("failed mock writer does not consume; valid retry succeeds once",()=>{
  const store=new NbaOddsmakerRehearsal();
  assert.deepEqual(store.publish({...good,failMockWriter:true}),{published:false,reason:"MOCK_WRITER_FAILED"});
  assert.deepEqual(store.counts(),{published:0,consumed:0,mockPublisherCalls:1});
  assert.equal(store.publish(good).published,true);
  assert.equal(store.publish(good).published,true);
  assert.deepEqual(store.counts(),{published:1,consumed:1,mockPublisherCalls:2});
});
test("same receipt ID signed for different payload cannot publish twice",()=>{
  const store=new NbaOddsmakerRehearsal();
  assert.equal(store.publish(good).published,true);
  const changed={...payload,why:"second candidate"};
  assert.deepEqual(store.publish({...good,payload:changed,receipt:signed(changed)}),{published:false,reason:"RECEIPT_CONSUMED"});
  assert.deepEqual(store.counts(),{published:1,consumed:1,mockPublisherCalls:1});
});
test("disabled synthetic baseline invokes writer without receipt but does not consume",()=>{
  const store=new NbaOddsmakerRehearsal();
  assert.equal(store.publish({...good,context:{...context,enabled:false},receipt:undefined}).published,true);
  assert.deepEqual(store.counts(),{published:1,consumed:0,mockPublisherCalls:1});
});

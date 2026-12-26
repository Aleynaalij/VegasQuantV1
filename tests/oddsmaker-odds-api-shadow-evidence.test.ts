import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { OddsApiShadowBatch, officialFactReceipt, REVIEW_SECRET_REFERENCE,
  type ExactShadowCandidate, type ShadowTransport } from "../scripts/oddsmaker/odds-api-shadow-evidence.ts";

const now = "2026-12-26T20:00:00Z";
const startsAt = "2026-12-26T20:30:00Z";
const ninja = (n:number)=>n.toString(16).padStart(64,"0");
const nba = (market:string,i:number):ExactShadowCandidate=>({
  candidateFingerprint:ninja(i), eventId:"a".repeat(32),sport:"nba",startsAt,home:"Fixture Home",away:"Fixture Away",
  player:"Fixture Player",market,period:"full",side:"Over",point:"11.5",price:-175,book:"fanduel",
});
const nfl = (market:string,i:number):ExactShadowCandidate=>({...nba(market,i),eventId:"b".repeat(32),sport:"nfl"});
const nkeys = ["points","rebounds","assists","threes"];
const fkeys = ["passing_yards","rushing_yards","receiving_yards","receptions"];
const expectedKeys = ["player_points_alternate","player_rebounds_alternate","player_assists_alternate","player_threes_alternate",
  "player_pass_yds_alternate","player_rush_yds_alternate","player_reception_yds_alternate","player_receptions_alternate"];
const fixture = (c:ExactShadowCandidate,key:string[])=> ({
  id:c.eventId,sport_key:c.sport==="nba"?"basketball_nba":"americanfootball_nfl",
  home_team:c.home,away_team:c.away,commence_time:c.startsAt,bookmakers:[{key:c.book,markets:key.map(k=>({
    key:k,last_update:"2026-12-26T19:58:00Z",outcomes:[{name:c.side,description:c.player,point:Number(c.point),price:c.price}]
  }))}]
});
const bytes = (v:unknown)=>Buffer.from(JSON.stringify(v));
const good = (c:ExactShadowCandidate,key:string[])=>({status:200,body:bytes(fixture(c,key))});
const one = (c:ExactShadowCandidate,fn:ShadowTransport)=>new OddsApiShadowBatch(fn,()=>now).run([{candidates:[c]}]);

test("two event requests exactly eight reserved credits, no key in URLs; all eight matches only shadow",async()=>{
  const nc=nkeys.map((k,i)=>nba(k,i+1)),fc=fkeys.map((k,i)=>nfl(k,i+5));
  const urls:string[]=[];
  const batch=new OddsApiShadowBatch(async req=>{
    assert.equal(req.secretReference,REVIEW_SECRET_REFERENCE);
    const url=new URL(req.url);urls.push(req.url);
    assert.equal(url.hostname,"api.the-odds-api.com");
    assert.equal(url.searchParams.get("bookmakers"),"fanduel,draftkings");
    assert.equal(url.searchParams.has("apiKey"),false);
    const keys=url.searchParams.get("markets")!.split(",");
    assert.equal(keys.length,4);
    assert(keys.every(k=>expectedKeys.includes(k)));
    return good(url.pathname.includes("basketball_nba")?nc[0]:fc[0],keys);
  },()=>now);
  const result=await batch.run([{candidates:nc},{candidates:fc}]);
  assert.equal(result.requestsAttempted,2); assert.equal(result.creditsReserved,8); assert.equal(urls.length,2);
  assert.equal(result.receipts.length,8); assert.equal(result.publisherPermit,false);
  assert(result.receipts.every(x=>x.disposition==="SHADOW_RECHECK"&&x.publisherPermit===false&&
    x.classification==="SAME_UPSTREAM_RECHECK"&&x.observationGranularity==="MARKET_LEVEL"&&
    x.providerObservedAt==="2026-12-26T19:58:00.000Z"&&x.retrievedAt===now&&x.rawSha256?.length===64));
  await assert.rejects(()=>batch.run([{candidates:nc}]),/ALREADY_USED/);
});
test("hash binds raw bytes and does not hash reconstructed JSON",async()=>{
  const c=nba("points",1);const raw=Buffer.from(JSON.stringify(fixture(c,["player_points_alternate"]),null,2));
  const r=await one(c,async()=>({status:200,body:raw}));
  assert.equal(r.receipts[0].rawSha256,createHash("sha256").update(raw).digest("hex"));
});
test("fixture, book, market, side, point, player, price and ambiguity all fail closed",async()=>{
  const c=nba("points",1);
  const changes:[(v:ReturnType<typeof fixture>)=>void,string][]=[
    [v=>{v.id="wrong"},"FIXTURE_MISMATCH"],
    [v=>{v.home_team="wrong"},"FIXTURE_MISMATCH"],
    [v=>{v.bookmakers[0].key="draftkings"},"BOOK_UNAVAILABLE_OR_AMBIGUOUS"],
    [v=>{v.bookmakers[0].markets[0].key="player_points"},"MARKET_UNAVAILABLE_OR_AMBIGUOUS"],
    [v=>{v.bookmakers[0].markets[0].outcomes[0].name="Under" as "Over"},"EXACT_OUTCOME_MISSING_OR_AMBIGUOUS"],
    [v=>{v.bookmakers[0].markets[0].outcomes[0].point=12.5},"EXACT_OUTCOME_MISSING_OR_AMBIGUOUS"],
    [v=>{v.bookmakers[0].markets[0].outcomes[0].description="Other Player"},"EXACT_OUTCOME_MISSING_OR_AMBIGUOUS"],
    [v=>{v.bookmakers[0].markets[0].outcomes[0].price=-180},"PRICE_CHANGED"],
    [v=>{v.bookmakers[0].markets[0].outcomes.push({...v.bookmakers[0].markets[0].outcomes[0]})},"EXACT_OUTCOME_MISSING_OR_AMBIGUOUS"],
    [v=>{v.bookmakers[0].markets[0].last_update="2026-12-26T19:49:00Z"},"STALE_SOURCE_TIME"],
    [v=>{v.bookmakers[0].markets[0].last_update="2026-12-26T20:01:00Z"},"INVALID_SOURCE_TIME"],
    [v=>{v.bookmakers[0].markets[0].last_update=""},"INVALID_SOURCE_TIME"],
  ];
  for(const [mut,reason] of changes){
    const v=fixture(c,["player_points_alternate"]);mut(v);
    const r=await one(c,async()=>({status:200,body:bytes(v)}));
    assert.equal(r.receipts[0].reason,reason);assert.equal(r.receipts[0].disposition,"HOLD");
    assert.equal(r.receipts[0].publisherPermit,false);
  }
});
test("malformed batch or duplicate fingerprint reserves zero, does not call transport",async()=>{
  let calls=0;const f:ShadowTransport=async()=>{calls++;throw Error("must not call");};
  const c=nba("points",1);
  for(const groups of [
    [{candidates:[c,c]}],
    [{candidates:[c]},{candidates:[nba("rebounds",2)]}],
    [{candidates:[c]},{candidates:[nfl("receptions",2)]},{candidates:[nba("assists",3)]}],
    [{candidates:[nba("constructor",9)]}],
    [{candidates:[{...c,point:"11.50"}]}],
    [{candidates:[{...c,startsAt:now}]}],
  ]){
    const r=await new OddsApiShadowBatch(f,()=>now).run(groups);
    assert.equal(r.creditsReserved,0);assert.equal(r.requestsAttempted,0);assert(r.receipts.every(x=>x.disposition==="HOLD"));
  }
  assert.equal(calls,0);
});
test("transport failure or timeout reserves budget once, never retries and keeps credential-like errors redacted",async()=>{
  const c=nba("points",1);
  const fail=await one(c,async()=>{throw Error("private secret should not surface")});
  assert.equal(fail.requestsAttempted,1);assert.equal(fail.creditsReserved,1);assert.equal(fail.receipts[0].reason,"TRANSPORT_OR_PARSE_FAILURE");
  assert.equal(JSON.stringify(fail).includes("private secret"),false);
  let count=0,aborted=false;
  const b=new OddsApiShadowBatch(async request=>new Promise(()=>{count++;request.signal.addEventListener("abort",()=>{aborted=true;});}),()=>now,5);
  const timed=await b.run([{candidates:[c]}]);
  assert.equal(timed.creditsReserved,1);assert.equal(timed.receipts[0].disposition,"HOLD");assert.equal(count,1);assert.equal(aborted,true);
  await assert.rejects(()=>b.run([{candidates:[c]}]),/ALREADY_USED/);
});
test("non-200 and invalid JSON are HOLD",async()=>{
  const c=nba("points",1);
  for(const r of [{status:429,body:Buffer.from("{}")},{status:200,body:Buffer.from("{bad")}]) {
    const a=await one(c,async()=>r);assert.equal(a.creditsReserved,1);assert.equal(a.receipts[0].disposition,"HOLD");
  }
});
test("official fact contract is never independently attested or a permit, rejects stale chronology and URL impersonation",()=>{
  const e = {fixtureId:"f",subjectId:"p",role:"AVAILABILITY" as const,originalPublishedAt:"2026-12-26T19:00:00Z",
    retrievedAt:now,sourceUrl:"https://ak-static.cms.nba.com/referee/injury/fixture.pdf",rawSha256:ninja(1),
    sourcePrincipal:"fixture-owner",factualClaim:"synthetic test"};
  const r=officialFactReceipt(e);assert.equal(r.verification,"UNVERIFIED_CAPTURE");assert.equal(r.publisherPermit,false);
  assert.throws(()=>officialFactReceipt({...e,originalPublishedAt:"2026-12-27T00:00:00Z"}));
  assert.throws(()=>officialFactReceipt({...e,sourceUrl:"https://nba.com.example.org/fixture"}));
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lineOfDayFromReviewedSelection, bestReviewedLine, parseLineReviewPackets } from "../src/lib/zone-line-of-day-publication.mjs";

const now=Date.parse("2026-12-29T17:00:00Z");
const at=(minutes:number)=>new Date(now+minutes*60000).toISOString();
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const sha=(s:string)=>s.repeat(64);
function example():any {
  const game={sport:"nhl",id:id(1),providerId:"401893026",away:"St. Louis Blues",home:"Colorado Avalanche",
    start:at(120),tbd:false,status:"STATUS_SCHEDULED",scheduleObservedAt:at(-1),scheduleUrl:"https://nhl.com/schedule"};
  const rows=["away","home"].map((side,i)=>({id:id(10+i),game_id:game.id,fingerprint:sha("a"),
    observed_at:at(-4),expires_at:at(26),payload:{game_id:game.id,sport:"nhl",market:"h2h",book:"FanDuel",
      selection:side==="away"?game.away:game.home,side,player:null,athlete_id:null,direction:null,line:null,
      period:"full_game",settlement:"including_overtime_shootout",odds:side==="away"?176:-215,
      observed_at:at(-4),expires_at:at(26),source:{url:"https://api.the-odds-api.com/v4/sports/icehockey_nhl/odds",
      sha256:sha("b"),retrieved_at:at(-3)}}}));
  const market=rows.map(r=>({id:r.id,...r.payload}));
  const common={gameId:game.id,providerId:game.providerId,url:"https://nhl.com/blues/news/example",
    sha256:sha("c"),observedAt:at(-10)};
  const packet={game,selectionId:id(20),expectedQuoteIds:rows.map(r=>r.id),market:"h2h",side:"home",
    reviewer:"reviewer",approvedAt:at(-1),reviewExpiresAt:at(4),shortReason:"Example home advantage with an opposing risk.",
    reviewedWhy:"Example home advantage with an opposing risk. Additional reviewed context.",
    reviewedRisk:"Example downside was reviewed.",
    bookEvidence:{gameId:game.id,providerId:game.providerId,market:"h2h",book:"FanDuel",
      url:"https://fanduel.com/research/example",sha256:sha("d"),observedAt:at(-3),away:176,home:-215},
    context:[{...common,kind:"support",dimension:"matchup",side:"home",detail:"Example home advantage with an opposing risk."},
      {...common,kind:"support",dimension:"rest",side:"home",detail:"Example rest"},
      {...common,kind:"risk",dimension:"form",side:"home",severity:"moderate",detail:"Example opposing risk"},
      ...["home","away"].map(side=>({...common,kind:"availability",dimension:"roster",side,status:"reviewed-no-unresolved-material-change",detail:"Example review"}))]};
  const page={version:1,sport:"nhl",access:true,generated_at:at(0),games:[{id:game.id,provider_id:game.providerId,sport:game.sport,start_time:game.start,
    completed:false,start_time_tbd:false,status:game.status,away:{name:game.away},home:{name:game.home},
    source:{retrieved_at:at(-15)}}],markets:market,selections:[{id:packet.selectionId,game_id:game.id,market_id:market[1].id,
      market:market[1],classification:"QUALITATIVE_EDITORIAL",published_at:at(-2),expires_at:at(26),why:packet.reviewedWhy,risk:packet.reviewedRisk}]};
  return {packet,page,rows};
}
test("only approved existing publication backed by current exact pair produces minimal Gambly card",()=>{
  const {packet,page,rows}=example();const result:any=lineOfDayFromReviewedSelection(packet,page,rows,now);
  assert.ok(result);assert.deepEqual(result.line,{id:packet.selectionId,sport:"nhl",eventId:"401893026",
    matchup:"St. Louis Blues @ Colorado Avalanche",market:"Moneyline",selectionLabel:"Colorado Avalanche",side:"home",
    threshold:null,americanPrice:-215,book:"FanDuel",quotedAt:at(-4),expiresAt:at(4),startAt:at(120),
    reasoning:packet.shortReason,gamblyText:"NHL: Colorado Avalanche moneyline (St. Louis Blues @ Colorado Avalanche, Dec 29, 2026 ET)"});
  assert.doesNotMatch(JSON.stringify(result.line),/sha256|reviewer|probability|bookEvidence|approvedAt/);
  assert.deepEqual(bestReviewedLine([null,result]),result.line);
});
test("no config, malformed config, duplicate matches, wrong sport or empty source cannot select",()=>{
  const {packet}=example();
  assert.deepEqual(parseLineReviewPackets(undefined),[]);assert.deepEqual(parseLineReviewPackets("not-json"),[]);
  assert.deepEqual(parseLineReviewPackets(JSON.stringify([packet,packet])),[]);
  assert.equal(parseLineReviewPackets(JSON.stringify([packet])).length,1);
  assert.deepEqual(parseLineReviewPackets(JSON.stringify([{...packet,game:{...packet.game,sport:"nba"}}])),[]);
  assert.equal(bestReviewedLine([null]),null);
});
test("member access, positive status, exact publication and quote identities are mandatory",()=>{
  for(const mutate of [(x:any)=>x.page.access=false,(x:any)=>x.page.generated_at=at(-3),(x:any)=>x.page.selections=[],
    (x:any)=>x.page.selections[0].market_id=id(90),(x:any)=>x.page.markets[1]={...x.page.markets[1],id:id(90)},
    (x:any)=>x.rows[1].payload.odds=-220,(x:any)=>x.page.selections[0].why="Other reason",
    (x:any)=>x.page.games[0].status="STATUS_DELAYED",(x:any)=>x.page.games[0].source.retrieved_at=at(-31),
    (x:any)=>x.packet.expectedQuoteIds=[id(10),id(99)],(x:any)=>x.packet.approvedAt=at(1),
    (x:any)=>x.packet.reviewExpiresAt=at(-1),(x:any)=>x.packet.shortReason="Invented", (x:any)=>x.page.selections[0].published_at=at(-1440)]){
    const x=example();mutate(x);assert.equal(lineOfDayFromReviewedSelection(x.packet,x.page,x.rows,now),null);
  }
});
test("HTTP reader uses user-scoped auth before data, no writes or public caching",()=>{
  const route=readFileSync("src/app/api/zone/line-of-day/route.ts","utf8");
  assert.match(route,/requestUser\(req\)/);
  assert.match(route,/rpc\("membership_status"\)/);
  assert.match(route,/rpc\("age_verification_status"\)/);
  assert.ok(route.indexOf("requestUser(req)")<route.indexOf("parseLineReviewPackets(process.env"));
  assert.match(route,/private, no-store/);
  assert.match(route,/\.in\("id", quoteIds\)/);
  assert.match(route,/new Set\(\[\.\.\.ids, \.\.\.packet\.expectedQuoteIds\]\)\]/);
  assert.doesNotMatch(route,/serviceDb|\.insert\(|\.upsert\(|\.update\(|\.delete\(|fetch\(/);
  assert.match(route,/if \(!packets.length\) return reply\(null\)/);
});

function refreshed():any {
  const x=example();
  x.packet.receiptRefreshPolicy="same-price-v2";
  x.packet.originalQuoteAnchors=x.rows.map((r:any)=>({id:r.id,fingerprint:r.fingerprint,receiptSha256:r.payload.source.sha256,
    retrievedAt:r.payload.source.retrieved_at,observedAt:r.observed_at,expiresAt:r.expires_at}));
  const fresh=x.rows.map((r:any,i:number)=>({...structuredClone(r),id:id(30+i),fingerprint:sha("e"),observed_at:at(-0.5),expires_at:at(29.5),
    payload:{...structuredClone(r.payload),observed_at:at(-0.5),expires_at:at(29.5),source:{...r.payload.source,sha256:sha("f"),retrieved_at:at(-0.4)}}}));
  x.page.markets=fresh.map((r:any)=>({id:r.id,...structuredClone(r.payload)}));
  x.rows.push(...fresh);
  return x;
}
test("v2 same prices + original anchors + entirely new complete receipt produce updated quote without renewed approval",()=>{
  const {packet,page,rows}=refreshed();
  const r:any=lineOfDayFromReviewedSelection(packet,page,rows,now);assert.ok(r);
  assert.equal(r.line.id,packet.selectionId);assert.equal(r.line.americanPrice,-215);
  assert.equal(r.line.quotedAt,at(-0.5));assert.equal(r.line.expiresAt,at(4));
  assert.equal(r.audit.receiptRefresh,true);
  assert.deepEqual(r.audit.originalQuoteIds,[id(10),id(11)]);
  assert.deepEqual(r.audit.currentQuoteIds,[id(30),id(31)]);
  assert.doesNotMatch(JSON.stringify(bestReviewedLine([r])),/audit|sha256|Fingerprint|Receipt|reviewer/);
});
test("v2 fails closed for missing original, changed terms, partial/newer ambiguities, changed evidence, expiry, and revocation",()=>{
  const change=(x:any,i:number,k:string,v:any)=>{x.rows[i+2].payload[k]=v;x.page.markets[i][k]=v;};
  for(const mutate of [
    (x:any)=>delete x.packet.receiptRefreshPolicy,
    (x:any)=>delete x.packet.originalQuoteAnchors,
    (x:any)=>x.packet.originalQuoteAnchors[0].receiptSha256=sha("9"),
    (x:any)=>x.rows[0].fingerprint=sha("9"),
    (x:any)=>x.rows[0].payload.odds=180,
    (x:any)=>x.rows.splice(0,1),
    (x:any)=>x.page.selections=[],
    (x:any)=>x.page.selections[0].risk="Changed risk",
    (x:any)=>x.page.selections[0].market.side="away",
    (x:any)=>x.page.selections[0].expires_at=at(-1),
    (x:any)=>x.page.markets.pop(),
    (x:any)=>x.rows.pop(),
    (x:any)=>x.rows.push(structuredClone(x.rows[2])),
    (x:any)=>change(x,0,"odds",180),
    (x:any)=>change(x,1,"odds",-220),
    (x:any)=>change(x,1,"period","first_period"),
    (x:any)=>change(x,0,"settlement","regulation_only"),
    (x:any)=>change(x,0,"selection","Other team"),
    (x:any)=>change(x,0,"side","home"),
    (x:any)=>change(x,0,"line",1),
    (x:any)=>change(x,0,"player","Other player"),
    (x:any)=>{x.page.markets[0]={id:x.rows[0].id,...x.rows[0].payload};x.rows.splice(2,1);},
    (x:any)=>{x.rows[2].payload.source.sha256=sha("9");x.page.markets[0].source.sha256=sha("9");},
    (x:any)=>{for(let i=0;i<2;i++){x.rows[i+2].payload.source.sha256=sha("b");x.page.markets[i].source.sha256=sha("b");}},
    (x:any)=>x.packet.bookEvidence.observedAt=at(-31),
    (x:any)=>x.packet.game.scheduleObservedAt=at(-7),
    (x:any)=>x.packet.context.find((e:any)=>e.kind==="availability").observedAt=at(-31),
    (x:any)=>x.packet.reviewExpiresAt=at(-1),
    (x:any)=>x.page.games[0].start_time=at(121),
    (x:any)=>x.page.games[0].provider_id="12345",
    (x:any)=>x.page.games[0].completed=true,
    (x:any)=>x.page.access=false,
    (x:any)=>x.packet.approvedAt=at(-5),
  ]){const x=refreshed();mutate(x);assert.equal(lineOfDayFromReviewedSelection(x.packet,x.page,x.rows,now),null);}
});
test("v2 exact original still checks anchors before allowing any receipt",()=>{
  const x=refreshed();x.rows=x.rows.slice(0,2);x.page.markets=x.rows.map((r:any)=>({id:r.id,...r.payload}));
  assert.ok(lineOfDayFromReviewedSelection(x.packet,x.page,x.rows,now));
  x.packet.originalQuoteAnchors[1].receiptSha256=sha("9");
  assert.equal(lineOfDayFromReviewedSelection(x.packet,x.page,x.rows,now),null);
});

test("v2 availability boundary bounds returned lifetime for original and refreshed quote identities",()=>{
  for(const useRefresh of [false,true]){
    const x=refreshed();
    if(!useRefresh){x.rows=x.rows.slice(0,2);x.page.markets=x.rows.map((r:any)=>({id:r.id,...r.payload}));}
    const one=x.packet.context.find((e:any)=>e.kind==="availability");
    one.observedAt=at(-29.5); // still valid at approval/read, expires in 30 seconds
    const r:any=lineOfDayFromReviewedSelection(x.packet,x.page,x.rows,now);
    assert.ok(r);assert.equal(r.line.expiresAt,at(0.5));
    assert.equal(r.line.quotedAt,useRefresh?at(-0.5):at(-4));
    assert.ok(lineOfDayFromReviewedSelection(x.packet,x.page,x.rows,Date.parse(at(0.5))-1));
    assert.equal(lineOfDayFromReviewedSelection(x.packet,x.page,x.rows,Date.parse(at(0.5))),null);
  }
});
test("malformed v2 context is a null result, not a thrown error",()=>{
  const invalid=[null,{},[null],[],["availability"],[{kind:"availability",observedAt:null}]];
  for(const context of invalid){const x=refreshed();x.packet.context=context;assert.equal(lineOfDayFromReviewedSelection(x.packet,x.page,x.rows,now),null);}
  for(const bad of [null,{},42,"not-a-date"]){const x=refreshed();x.packet.context.find((e:any)=>e.kind==="availability").observedAt=bad;
    assert.equal(lineOfDayFromReviewedSelection(x.packet,x.page,x.rows,now),null);}
  const x=refreshed();assert.equal(lineOfDayFromReviewedSelection(x.packet,x.page,x.rows,NaN),null);
});
test("v1 exact-ID default retains original same-day availability policy",()=>{
  const x=example();x.packet.context.filter((e:any)=>e.kind==="availability").forEach((e:any)=>{e.observedAt=at(-31);});
  const r:any=lineOfDayFromReviewedSelection(x.packet,x.page,x.rows,now);assert.ok(r);assert.equal(r.line.expiresAt,at(4));
});

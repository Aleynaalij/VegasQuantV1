import test from "node:test";
import assert from "node:assert/strict";
import { editorialShortlist, reviewCandidate, teamMoneyline } from "../src/lib/zone-line-of-day.mjs";

const now=Date.parse("2026-12-29T17:00:00Z");
const at=(minutes:number)=>new Date(now+minutes*60000).toISOString();
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const h=(s:string)=>s.repeat(64);
const urls={nba:"https://nba.com/game",nfl:"https://nfl.com/game",nhl:"https://nhl.com/game",ncaab:"https://ncaa.com/game"};
function fixture(sport:"nba"|"nfl"|"nhl"|"ncaab"="nba",n=1):any {
  const game={sport,id:id(n),providerId:String(123+n),away:"Away Club",home:"Home Club",start:at(120),
    tbd:false,status:"STATUS_SCHEDULED",scheduleObservedAt:at(-1),scheduleUrl:urls[sport]};
  const source="https://api.the-odds-api.com/v4/sports/fixture/odds";
  const common={game_id:game.id,observed_at:at(-4),fingerprint:h("a")};
  const rows=sport==="nba"||sport==="nfl"?[{...common,id:id(90),kind:"odds",source,recorded_at:at(-3),
    payload:{book:"FanDuel",market:"h2h",tipoff:at(120),event_id:"provider-event",away_team:game.away,home_team:game.home,
      provider_updated_at:at(-4),outcomes:[{name:game.away,price:120},{name:game.home,price:-140}]}}]:
    ["away","home"].map((side,i)=>({...common,id:id(90+i),expires_at:at(26),payload:{game_id:game.id,sport,
      book:"FanDuel",market:"h2h",period:"full_game",settlement:sport==="nhl"?"including_overtime_shootout":"including_overtime",
      side,selection:side==="away"?game.away:game.home,odds:side==="away"?120:-140,
      line:null,player:null,athlete_id:null,direction:null,observed_at:at(-4),expires_at:at(26),
      source:{url:source,sha256:h("b"),retrieved_at:at(-3)}}}));
  const ctx={gameId:game.id,providerId:game.providerId,url:urls[sport],sha256:h("c"),observedAt:at(-10)};
  return {game,market:"h2h",side:"home",rows,rowsComplete:true,bookEvidence:{gameId:game.id,providerId:game.providerId,book:"FanDuel",market:"h2h",
    url:"https://www.fanduel.com/research/fixture",sha256:h("d"),observedAt:at(-4),away:120,home:-140},
    context:[{...ctx,kind:"support",dimension:"matchup",side:"home",detail:"Synthetic matchup reason"},
      {...ctx,kind:"support",dimension:"rest",side:"home",detail:"Synthetic rest reason"},
      {...ctx,kind:"risk",dimension:"form",side:"home",severity:"moderate",detail:"Synthetic opposition risk"},
      {...ctx,kind:"availability",dimension:"roster",side:"home",status:"reviewed-no-unresolved-material-change",detail:"Synthetic human review"},
      {...ctx,kind:"availability",dimension:"roster",side:"away",status:"reviewed-no-unresolved-material-change",detail:"Synthetic human review"}]};
}
test("the actual four sport observation shapes produce a private review-only packet, never an approval",()=>{
  for(const sport of ["nba","nfl","nhl","ncaab"] as const){
    const p=fixture(sport);const r:any=reviewCandidate(p,now);
    assert.equal(r.state,"REVIEW_ONLY");assert.equal(r.price,-140);assert.equal(r.oppositePrice,120);
    assert.equal(r.line,null);assert.equal(r.expiresAt,at(5));assert.equal(r.quoteIds.length,sport==="nba"||sport==="nfl"?1:2);
    assert.doesNotMatch(JSON.stringify(r),/"(?:ev|probability|confidence|approved|publish)":/i);
  }
});
test("positive status, fixture and fresh official schedule required",()=>{
  for(const status of [null,"STATUS_DELAYED","STATUS_FINAL","UNKNOWN","LIVE","STATUS_POSTPONED"]){
    const p=fixture();p.game.status=status;assert.equal(reviewCandidate(p,now).state,"HOLD");
  }
  for(const patch of [{providerId:"bad"},{tbd:true},{start:at(-1)},{start:at(1440)},{scheduleObservedAt:at(-6)},{scheduleUrl:"https://nba.com.evil.test"}]){
    const p=fixture();Object.assign(p.game,patch);assert.equal(reviewCandidate(p,now).state,"HOLD");
  }
});
test("latest incomplete, malformed, ambiguous, future or stale snapshot never falls back",()=>{
  const p=fixture();const newer=structuredClone(p.rows[0]);newer.observed_at=at(-1);newer.payload.outcomes.pop();
  assert.equal(teamMoneyline(p.game,[...p.rows,newer],now),null);
  for(const change of [(r:any)=>r.payload.outcomes[0].name="different",
    (r:any)=>r.payload.outcomes[0].price=0,(r:any)=>r.payload.provider_updated_at=at(-5),
    (r:any)=>r.observed_at=at(-30),(r:any)=>r.observed_at=at(1),(r:any)=>r.recorded_at="bad",
    (r:any)=>r.payload.tipoff=at(180)]){
    const x=fixture();change(x.rows[0]);assert.equal(teamMoneyline(x.game,x.rows,now),null);
  }
  assert.equal(teamMoneyline(p.game,[p.rows[0],p.rows[0]],now),null);
});
test("sports pair must preserve snapshot, side, settlement, expiry and both prices",()=>{
  for(const change of [(x:any)=>x.rows.pop(),(x:any)=>x.rows[1].payload.side="away",
    (x:any)=>x.rows[1].payload.source.sha256=h("e"),(x:any)=>x.rows[1].payload.settlement="including_overtime",
    (x:any)=>x.rows[0].expires_at=at(-1),(x:any)=>x.rows[1].payload.selection="Other"]){
    const x=fixture("nhl");change(x);assert.equal(teamMoneyline(x.game,x.rows,now),null);
  }
});
test("same exact corroborated price and source required; no copied receipt, stale or wrong game",()=>{
  for(const change of [{home:-150},{away:130},{book:"Other"},{market:"spreads"},{gameId:id(2)},{observedAt:at(-30)},
    {url:"https://fanduel.com.evil.test"},{sha256:h("a")}]){
    const p=fixture();Object.assign(p.bookEvidence,change);assert.equal(reviewCandidate(p,now).state,"HOLD");
  }
});
test("independent contextual evidence, risks and both team availability reviews required; all props disabled",()=>{
  for(const change of [(x:any)=>x.context.splice(0,1),(x:any)=>x.context.splice(2,1),
    (x:any)=>x.context[2].severity="material",(x:any)=>x.context[3].status="Active",
    (x:any)=>x.context[4].status="Questionable",(x:any)=>x.context[4].side="home",
    (x:any)=>x.context[0].observedAt=at(-24*60),(x:any)=>x.context[0].url="https://espn.com/game",
    (x:any)=>x.context[0].providerId="99",(x:any)=>x.market="player_rebounds",
    (x:any)=>x.player="same name",(x:any)=>x.rowsComplete=false]){
    const x=fixture();change(x);assert.equal(reviewCandidate(x,now).state,"HOLD");
  }
});
test("deterministic bounded shortlist, contradictions held, never ranks by price",()=>{
  const a=fixture("nba",1),b=fixture("nba",2),c=fixture("nhl",3),d=fixture("nba",4),e=fixture("nba",5),f=fixture("nfl",6),g=fixture("ncaab",7);
  const input=[a,b,c,d,e,f,g];const x:any=editorialShortlist(input,now),y=editorialShortlist([...input].reverse(),now);
  assert.deepEqual(x,y);assert.equal(x.reviews.length,5);assert.ok(x.reviews.filter((r:any)=>r.sport==="nba").length<=3);
  const dup=editorialShortlist([a,{...a,side:"away"}],now);assert.equal(dup.reviews.length,0);assert.equal(dup.holds.length,2);
  assert.equal(editorialShortlist(Array(201).fill(a),now).state,"UNAVAILABLE");
});

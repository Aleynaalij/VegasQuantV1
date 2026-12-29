import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseNBAPropPacket, nbaEditorialLine } from "../src/lib/zone-line-of-day-nba-prop.mjs";
const now=Date.parse("2026-12-29T19:00:00Z");
const at=(m:number)=>new Date(now+m*60000).toISOString();
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const sha=(c:string)=>c.repeat(64);
function example():any {
  const game={sport:"nba",id:id(1),providerId:"123456789",quoteEventId:"a".repeat(32),away:"Test Wolves",home:"Test Bees",awayCode:"TWL",homeCode:"TBE",startAt:at(300),scheduleUrl:"https://www.espn.com/nba/game/_/gameId/123456789"};
  const quote=(n:number,m:number,odds:number)=>({id:id(n),game_id:game.id,provider:"The Odds API NBA props",kind:"prop",source:"https://api.the-odds-api.com/v4/sports/basketball_nba/events/"+game.quoteEventId+"/odds",
    observed_at:at(m),recorded_at:at(m+1),fingerprint:sha(n===2?"b":"c"),payload:{book:"FanDuel",market:"player_rebounds",tipoff:at(310),event_id:game.quoteEventId,away_team:game.away,home_team:game.home,provider_updated_at:at(m),
      outcomes:[{description:"Fixture Player",name:"Over",point:3.5,price:-122},{description:"Fixture Player",name:"Under",point:3.5,price:odds}]}});
  const original=quote(2,-240,100),reviewed=quote(3,-43,-108);
  const anchor=(row:any)=>({id:row.id,fingerprint:row.fingerprint,observedAt:row.observed_at,recordedAt:row.recorded_at,odds:row.payload.outcomes[1].price});
  const packet={kind:"nba-editorial-prop-v1",game,selectionId:id(4),publicationKey:"fixture-only",athleteId:"6543210",player:"Fixture Player",team:"TWL",market:"player_rebounds",direction:"Under",threshold:3.5,historyGameId:id(5),reviewer:"Synthetic reviewer",shortReason:"Five recent games below the line.",reviewedRationale:"Five recent games below the line. Not a forecast.",reviewedRisk:"Team frontcourt absent; potential more rebounds.",reviewedUnknowns:"Lineup not confirmed.",originalQuote:anchor(original),reviewedQuote:anchor(reviewed),
    approvedAt:at(-26),evidenceReviewedAt:at(-20),reviewExpiresAt:at(300),publishedAt:at(-120),publicationExpiresAt:at(300),supersedesId:null,
    availability:{status:"not-listed-lineup-unconfirmed",athleteId:"6543210",team:"TWL",gameId:game.id,bothTeamsReported:true,url:"https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-29_01_30PM.pdf",sha256:sha("d"),checkedAt:at(-25),reportAt:at(-30)}};
  const publication={id:packet.selectionId,publication_key:packet.publicationKey,game_id:game.id,player:packet.player,market:packet.market,direction:packet.direction,line:"3.5",book:"FanDuel",analysis_kind:"QUALITATIVE_EDITORIAL",quote_observation_id:original.id,evidence:{athlete_id:packet.athleteId},supersedes_id:null,rationale:packet.reviewedRationale,risk:packet.reviewedRisk,unknowns:packet.reviewedUnknowns,odds:100,quote_observed_at:original.observed_at,quote_recorded_at:original.recorded_at,quote_source_url:original.source,published_at:packet.publishedAt,expires_at:packet.publicationExpiresAt};
  const stored={id:game.id,provider_id:game.providerId,tipoff:game.startAt,tipoff_tbd:false,status:"STATUS_SCHEDULED",away_score:null,home_score:null,away_team:game.away,home_team:game.home,away_abbreviation:game.awayCode,home_abbreviation:game.homeCode,source:game.scheduleUrl};
  const history={game_id:packet.historyGameId,athlete_id:packet.athleteId,team:game.away,player:packet.player,played:true};
  return {packet,publication,stored,original,reviewed,latest:[structuredClone(reviewed),structuredClone(original)],injury:[],history};
}
const read=(x:any,time=now)=>{const p=parseNBAPropPacket(JSON.stringify(x.packet));return p?nbaEditorialLine(p,x.publication,x.stored,x.original,x.reviewed,x.latest,x.injury,x.history,time):null;};
test("approved stale exact NBA rebound editorial is still visible with no executable or transfer claim",()=>{
 const x=example(),r:any=read(x);assert.ok(r);assert.equal(r.americanPrice,-108);assert.equal(r.threshold,3.5);assert.equal(r.side,"under");assert.equal(r.athleteId,"6543210");assert.equal(r.team,"TWL");assert.equal(r.market,"Rebounds");
 assert.equal(r.quotedAt,at(-43));assert.equal(r.quoteExpiresAt,at(-13));assert.equal(r.expiresAt,at(300));assert.equal(r.transferEligible,false);assert.equal(r.gamblyText,null);assert.equal(r.quoteStatus,"reviewed-last-seen");
 assert.doesNotMatch(JSON.stringify(r),/fingerprint|sha256|reviewer|probability|approvedAt|quote_observation_id/);assert.equal(read(x,Date.parse(at(300))),null);
});
test("routine changed, absent, partial or different-threshold latest quote retains only reviewed historical price and no transfer",()=>{
 for(const mutate of [(x:any)=>{x.latest[0].id=id(99);x.latest[0].payload.outcomes[1].price=-115;},(x:any)=>{x.latest[0].payload.outcomes[0].point=4.5;},(x:any)=>x.latest=[],(x:any)=>x.latest[0].payload.outcomes.pop(),(x:any)=>x.latest[1].observed_at=x.latest[0].observed_at]){
  const x=example();mutate(x);const r:any=read(x);assert.ok(r);assert.equal(r.americanPrice,-108);assert.equal(r.threshold,3.5);assert.equal(r.quoteStatus,"review-required");assert.equal(r.transferEligible,false);assert.equal(r.gamblyText,null);
 }
});
test("invalid original, reviewed receipt, player/team/history, known adverse availability, expiry, reschedule and editorial mutation all fail closed",()=>{
 for(const mutate of [
 (x:any)=>x.original.payload.outcomes[1].price=110,(x:any)=>x.reviewed.payload.outcomes[1].point=4.5,(x:any)=>x.reviewed.fingerprint=sha("f"),(x:any)=>x.reviewed.payload.outcomes.push(structuredClone(x.reviewed.payload.outcomes[1])),(x:any)=>x.reviewed.payload.event_id="b".repeat(32),(x:any)=>x.reviewed.payload.home_team="Wrong team",
 (x:any)=>x.publication.evidence.athlete_id="999",(x:any)=>x.publication.player="Namesake",(x:any)=>x.publication.supersedes_id=id(99),(x:any)=>x.publication.odds=-108,(x:any)=>x.publication.risk="changed",(x:any)=>x.publication.expires_at=at(-1),
 (x:any)=>x.history.team="Wrong team",(x:any)=>x.history.game_id=id(99),(x:any)=>x.history.athlete_id="999",(x:any)=>x.history.played=false,(x:any)=>x.stored.tipoff=at(301),(x:any)=>x.stored.status="STATUS_IN_PROGRESS",(x:any)=>x.stored.home_score=1,(x:any)=>x.stored.tipoff_tbd=true,
 (x:any)=>x.injury=[{payload:{status:"Out"}}],(x:any)=>x.injury=[{payload:{status:"Questionable"}}],(x:any)=>x.packet.availability.bothTeamsReported=false,(x:any)=>x.packet.availability.url="https://example.com/r",(x:any)=>x.packet.reviewExpiresAt=at(-1),(x:any)=>x.packet.approvedAt=at(-60),(x:any)=>x.packet.evidenceReviewedAt=at(-27),(x:any)=>x.packet.evidenceReviewedAt=at(1),(x:any)=>x.packet.availability.checkedAt=at(-19),(x:any)=>x.packet.shortReason="Invented claim", (x:any)=>x.packet.threshold=2.5,
 ]){const x=example();mutate(x);assert.equal(read(x),null);}
});
test("fresh reviewed quote is still not transferable without confirmed participation and independent executable price evidence",()=>{
 const x=example();x.reviewed.observed_at=at(-5);x.reviewed.recorded_at=at(-4);x.reviewed.payload.provider_updated_at=at(-5);x.packet.reviewedQuote.observedAt=at(-5);x.packet.reviewedQuote.recordedAt=at(-4);x.packet.approvedAt=at(-1);x.packet.evidenceReviewedAt=at(-0.5);x.latest[0]=structuredClone(x.reviewed);
 const r:any=read(x);assert.ok(r);assert.equal(r.quoteExpiresAt,at(25));assert.equal(r.transferEligible,false);assert.equal(r.gamblyText,null);
});
test("route does not bypass member/age or mutate and never falls back to team line when an NBA packet is configured",()=>{
 const route=readFileSync("src/app/api/zone/line-of-day/route.ts","utf8");
 assert.ok(route.indexOf('rpc("membership_status")')<route.indexOf("VQ_LINE_OF_DAY_NBA_PROP_REVIEW"));
 assert.ok(route.indexOf('rpc("age_verification_status")')<route.indexOf("VQ_LINE_OF_DAY_NBA_PROP_REVIEW"));
 assert.match(route,/if \(nbaConfigured !== undefined\)/);
 assert.match(route,/if \(!packet\) return reply\(null\)/);
 assert.match(route,/pub.data\[0\].id !== packet.selectionId/);
 assert.match(route,/if \(\[pub, superseded, game, original, reviewed, latest, injury, history\]\.some\(r=>r.error\)\) return reply\(null, 503\)/);
 assert.ok(route.indexOf("[pub, superseded, game, original, reviewed, latest, injury, history].some")<route.indexOf("superseded.data?.length"));
 assert.match(route,/auth.db.from\("nba_observations"\)/);
 assert.doesNotMatch(route,/serviceDb|\.insert\(|\.upsert\(|\.update\(|\.delete\(|fetch\(/);
});

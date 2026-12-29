import test from "node:test";
import assert from "node:assert/strict";
import type { DealerPost } from "../src/lib/dealer-post";
import { researchSpotlight, spotlightMatchup, type SpotlightRead } from "../src/lib/zone-research-spotlight";

const NOW=Date.parse("2026-12-29T04:30:00Z"); // Dec 28 Eastern
const U=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const post=(id:number,sport="nhl",card="nhl-charts:00000000-0000-4000-8000-000000000123",extra:Partial<DealerPost>={}):DealerPost=>({
  id:U(id),user_id:"dealer-registry",author_name:"name-not-authority",kind:"talk",sport,card,
  created_at:"2026-12-29T03:20:00Z",title:"Synthetic research",body:"Research only",legs:[],...extra,
});
const read=(posts:DealerPost[]):SpotlightRead=>({uid:"member",publisher:"dealer-registry",checkedAt:NOW,posts});
const review=(posts:DealerPost[])=>researchSpotlight("member","dealer-registry",read(posts),NOW);

test("NBA empty + genuine NHL Dealer publication still provides a neutral source link, not a favorite",()=>{
  const x=review([post(1)]);
  assert.equal(x.status,"ready");
  assert.deepEqual(x.publication,{id:U(1),label:"NHL matchup charts",href:`/community?sport=nhl&post=${U(1)}#post-${U(1)}`,publishedAt:"2026-12-29T03:20:00Z",today:true});
  assert.equal(x.observed,1); assert.equal(x.fresh,null); assert.equal(x.eligible,0); assert.equal(x.ranked,0);
});
test("strong historical single-play text or leaked raw-market fields cannot be promoted",()=>{
  const synthetic=post(2,"nba","vq-publication:v1",{title:"Sample Guard Over 20.5 points",body:"Sample Guard 99% historical",legs:["Sample Guard Over 20.5 (-110 at FanDuel)"]});
  const x=review([{...synthetic,quote_observed_at:"2026-12-29T04:29:00Z",available:true,odds:-110} as DealerPost]);
  assert.equal(x.publication?.label,"NBA Dealer research");
  assert.equal(x.eligible,0); assert.equal(x.ranked,0); assert.equal(x.fresh,null);
  assert.doesNotMatch(JSON.stringify(x.publication),/Sample Guard|20\.5|-110|99%/);
});
test("identity, marker, exact UUID, sport, publication time and ticket/watchlist filters fail closed",()=>{
  const bad=[
    post(1,"nhl",undefined as never,{user_id:"not-dealer",author_name:"TheDealer"}),
    post(2,"nba","forged",{author_name:"TheDealer"}),
    post(3,"nba","nhl-charts:00000000-0000-4000-8000-000000000123"),
    post(4,"nba","vq-publication:v1",{id:"bad/path"}),
    post(5,"nba","vq-publication:v1",{created_at:"2026-12-29T04:31:00Z"}),
    post(6,"nfl","vq-publication:v1",{title:"Worth a dollar of your time · Week 17"}),
    post(7,"nfl","vq-publication:v1",{title:"VQ early watchers"}),
    post(8,"nba","vq-publication:v1",{title:"Live pick update"}),
    post(9,"mlb","vq-publication:v1"),
  ];
  assert.equal(review(bad).observed,0); assert.equal(review(bad).publication,null);
});
test("latest verified archival publication is not today's line; member/read state never leaks across scopes",()=>{
  const prior=post(1,"nfl","nfl-wr:2026-12-27:17",{created_at:"2026-12-28T02:00:00Z"});
  const x=review([prior]); assert.equal(x.observed,0); assert.equal(x.publication?.today,false); assert.equal(x.ranked,0);
  assert.equal(researchSpotlight("B","dealer-registry",read([prior]),NOW).publication,null);
  assert.equal(researchSpotlight("member","reassigned",read([prior]),NOW).status,"unavailable");
  assert.equal(researchSpotlight("member","dealer-registry",{...read([prior]),checkedAt:NOW-120001},NOW).status,"unavailable");
  assert.equal(researchSpotlight("member","dealer-registry",{...read([prior]),posts:null},NOW).observed,null);
  assert.equal(researchSpotlight(null,"dealer-registry",read([prior]),NOW).publication,null);
});
test("bounded counts are unique publication IDs, not sportsbook line counts",()=>{
  const a=post(1),b=post(2);
  const x=review(Array.from({length:100},(_,i)=>i%2?a:b));
  assert.equal(x.observed,2); assert.equal(x.bounded,true); assert.equal(x.fresh,null);
  assert.equal(review(Array.from({length:101},(_,i)=>post(i+1))).status,"unavailable");
  assert.equal(review([post(1,"nhl",123 as never)]).publication,null);
});

test("matchup spotlight uses only current eligible schedule and exact destinations",()=>{
 const now=Date.parse("2026-12-29T17:00:00Z");
 const game={sport:"nba" as const,id:"fixture",away:"Away",home:"Home",start:"2026-12-29T18:00:00Z",tbd:false,status:"STATUS_SCHEDULED",href:"/nba/games/away-home"};
 assert.deepEqual(spotlightMatchup([game],now),{away:"Away",home:"Home",href:"/nba/games/away-home",label:"NBA · 1:00 PM ET"});
 for(const change of [{start:"2026-12-30T05:30:00Z"},{start:"2026-12-29T16:00:00Z"},{status:"STATUS_POSTPONED"},{status:"UNKNOWN"},{tbd:true},{href:"https://elsewhere.test/game"},{away:""}]){
  assert.equal(spotlightMatchup([{...game,...change}],now),null);
 }
 const final={...game,start:"2026-12-29T12:00:00Z",status:"STATUS_FINAL",href:"/nba/games/final"};
 assert.equal(spotlightMatchup([final,game],now)?.href,game.href);
 assert.match(spotlightMatchup([final],now)?.label??"",/Final/);
});

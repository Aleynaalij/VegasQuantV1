import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { approvedHomeClip, currentHomePodcast, podcastEpisodeLink, podcastHeroProps } from "../src/lib/home-podcast-contract.ts";
import { dailyCards } from "../src/lib/zone-daily-card-contract.ts";
import { featuredView, betOfDay, originalIdentityBadge } from "../src/lib/zone-feature-contract.ts";
import { deskQuery, researchParams } from "../src/lib/research-desk.ts";
import { researchOnDesk } from "../src/lib/desk-research-route.ts";
const now = Date.parse("2026-12-28T20:00:00Z");
const P1="11111111-1111-4111-8111-111111111111",P2="22222222-2222-4222-8222-222222222222",D="33333333-3333-4333-8333-333333333333";
const clip={id:"synthetic-clip",title:"Synthetic episode",creatorName:"Synthetic creator",show:"Synthetic Show",mediaSrc:"/media/podcast/synthetic-clip.mp4",captionsSrc:"/media/podcast/synthetic-clip.vtt",durationSeconds:42,fullEpisodeHref:"https://www.youtube.com/watch?v=abcdefghijk",approved:true,approvedAt:"2026-12-28T19:00:00Z",expiresAt:"2026-12-29T01:00:00Z",rightsReceiptId:"synthetic-only"};
test("no production clip installed; exact cleared clip only, private approval omitted",()=>{
 assert.equal(currentHomePodcast(),null);assert.equal(podcastHeroProps(null),null);
 const v=approvedHomeClip([clip],now)!; assert.equal(v.muted,true); assert.equal(v.autoplay,true);assert.equal(v.playsInline,true);assert.equal(v.durationSeconds,42);
 for (const seconds of [26.8,18]) assert.equal(approvedHomeClip([{...clip,durationSeconds:seconds}],now)?.durationSeconds,seconds);
 assert.deepEqual(podcastHeroProps(v),{src:clip.mediaSrc,captionsSrc:clip.captionsSrc,durationSec:42,title:clip.title,creatorName:clip.creatorName,show:clip.show,episodeHref:clip.fullEpisodeHref,muted:true,autoplay:true,playsInline:true});
 assert(!("rightsReceiptId" in v));assert(!("approvedAt" in v));
 for(const patch of [{approved:false},{expiresAt:"2026-12-28T19:00:00Z"},{durationSeconds:0},{durationSeconds:601},{durationSeconds:NaN},{durationSeconds:"26.8"},{show:""},{mediaSrc:"https://example.test/movie.mp4"},{captionsSrc:"//example.test/a.vtt"},{fullEpisodeHref:"https://www.youtube.com/watch?v=abcdefghijk&autoplay=1"},{rightsReceiptId:""},{creatorName:""},{id:"../evil"}]) assert.equal(approvedHomeClip([{...clip,...patch}],now),null);
 assert.equal(approvedHomeClip([clip,{...clip,id:"different"}],now),null);
 assert.equal(podcastEpisodeLink("https://www.youtube.com.evil.test/watch?v=abcdefghijk"),null);
});
const post={id:P1,user_id:D,title:"3PT Volume",body:"Research only",sport:"nba",legs:[],created_at:"2026-12-28T18:00:00Z",card:"nba-threes:2026-12-28"};
test("daily cards use authorized existing rows only, suppress stale and recommendations",()=>{
 const data=dailyCards({state:"ready",publisherId:D,rows:[post],complete:false},new Date(now));
 assert.equal(data.state,"ready"); if(data.state!=="ready") throw Error("missing");
 assert.equal(data.complete,false);assert.equal(data.cards[0].sourceFreshness,"unknown");
 assert.equal(data.cards[0].href,`/community?sport=nba&post=${P1}#post-${P1}`);
 for(const patch of [{user_id:P2},{created_at:"2026-12-27T18:00:00Z"},{created_at:"2026-12-29T02:00:00Z"},{card:"nba-threes:2026-12-27"},{legs:["unverified pick"]},{card:"unknown"},{card:"vq-publication:v1"},{id:"javascript:evil"}]){
  assert.deepEqual(dailyCards({state:"ready",publisherId:D,rows:[{...post,...patch}],complete:true},new Date(now)).cards,[]);
 }
 assert.deepEqual(dailyCards({state:"auth-required"},new Date(now)),{state:"auth-required",cards:[]});
 assert.deepEqual(dailyCards({state:"error"},new Date(now)),{state:"error",cards:[]});
 assert.deepEqual(dailyCards({state:"ready",publisherId:D,rows:[post,post],complete:true},new Date(now)).cards,[]);
});
const pre={state:"open",id:P1,kind:"trivia",question:"Synthetic question?",options:["A","B","C","D"],closesAt:"2026-12-28T21:00:00Z",mine:null,counts:null,total:null,answer:null,explanation:null,source:null};
test("featured view fails closed on reveal before vote, malformed or expired state",()=>{
 assert.equal(featuredView(pre,now).state,"open");
 assert.equal(featuredView({...pre,total:0},now).state,"unavailable");
 assert.equal(featuredView({...pre,answer:0},now).state,"unavailable");
 assert.equal(featuredView({...pre,closesAt:"2026-12-28T19:00:00Z"},now).state,"unavailable");
 assert.equal(featuredView({...pre,options:["A","A","C","D"]},now).state,"unavailable");
 const voted={...pre,state:"voted",mine:0,counts:[1,0,0,0],total:1,answer:2,explanation:"Synthetic verified explanation",source:"Synthetic receipt"};
 assert.equal(featuredView(voted,now).state,"voted");
 assert.equal(featuredView({...voted,total:100},now).state,"unavailable");
 assert.equal(featuredView({...voted,counts:[0,1,0,0]},now).state,"unavailable");
 assert.equal(featuredView({...voted,kind:"this-or-that",options:["A","B"],counts:[1,0]},now).state,"unavailable");
 assert.equal(featuredView({...pre,state:"closed",closesAt:"2026-12-28T19:00:00Z"},now).state,"closed");
 assert.equal(betOfDay().state,"pass");
 assert.equal(originalIdentityBadge("Detroit Lions","DET"),"DET");
 assert.equal(originalIdentityBadge("Jared Goff"),"JG");
});
test("existing research route contract retains filters, namespaced NBA and other query keys",()=>{
 const p=deskQuery("tab=props&q=existing&r.q=old&league=EPL","nba",{q:"new",market:"Points",split:"l5",team:"DET",sort:"line"},"r.");
 assert.equal(p.get("q"),"existing");assert.equal(p.get("r.q"),"new");
 assert.equal(researchParams(p.toString(),"r.").get("market"),"Points");
 assert.equal(researchParams(p.toString(),"r.").get("split"),"l5");
 assert.match(researchOnDesk("soccer",{q:"player",league:"EPL",market:"shots",split:"l5",team:"ARS",sort:"line"}),/\/soccer\?.*scope=all.*q=player.*league=EPL.*market=shots.*split=l5.*team=ARS.*sort=line#soccer-research/);
 assert.match(researchOnDesk("nba",{q:"A",market:"Points"}),/tab=props&r.q=A&r.market=Points#nba-research/);
});
test("featured proposal checks local database privacy, idempotent retry, close and eligibility",()=>{
 const r=spawnSync(process.execPath,["tests/sql/zone-engagement.mjs"],{encoding:"utf8"});
 assert.equal(r.status,0,r.stdout+r.stderr);
});

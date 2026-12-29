import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { currentHomePodcast } from "../src/lib/home-podcast-release";
const now = Date.parse("2026-12-29T00:00:00Z");
const base = "https://uowearboulykfcwnuirn.supabase.co/storage/v1/object/public/vq-podcast/";
const env = {
 VQ_HOME_PODCAST_ACTIVE: "nba",
 VQ_HOME_PODCAST_APPROVED_AT: "2026-12-28T00:00:00Z",
 VQ_HOME_PODCAST_EXPIRES_AT: "2026-12-30T00:00:00Z",
 VQ_HOME_PODCAST_ASSET_BASE: base,
 VQ_HOME_PODCAST_NBA_MEDIA: base + "hazie-nba-f4e4cc96.mp4",
 VQ_HOME_PODCAST_NFL_MEDIA: base + "hazie-nfl-b583cc41.mp4",
};
test("default off and exact one approved clip", ()=>{
 assert.equal(currentHomePodcast({},now),null);
 assert.equal(currentHomePodcast({...env,VQ_HOME_PODCAST_ACTIVE:"nba,nfl"},now),null);
 const nba=currentHomePodcast(env,now)!;
 assert.equal(nba.durationSec,26.8);
 assert.equal(nba.src,env.VQ_HOME_PODCAST_NBA_MEDIA);
 assert.equal(nba.burnedInCaptions,true);
 assert.equal(nba.episodeHref,"https://www.youtube.com/@HazieThoughts");
 assert.equal(currentHomePodcast({...env,VQ_HOME_PODCAST_NBA_POSTER:base+"hazie-nba-f4e4cc96.jpg"},now)?.poster,base+"hazie-nba-f4e4cc96.jpg");
 assert.equal(currentHomePodcast({...env,VQ_HOME_PODCAST_NBA_POSTER:base+"wrong.jpg"},now),null);
 assert.equal(nba.episodeLinkLabel,"More from Hazie Thoughts");
});
test("NFL requires verified burned-in captions or exact VTT",()=>{
 const nfl={...env,VQ_HOME_PODCAST_ACTIVE:"nfl"};
 assert.equal(currentHomePodcast(nfl,now),null);
 assert.equal(currentHomePodcast({...nfl,VQ_HOME_PODCAST_NFL_CAPTIONS:base+"wrong.vtt"},now),null);
 const ready=currentHomePodcast({...nfl,VQ_HOME_PODCAST_NFL_CAPTIONS:base+"hazie-nfl-b583cc41.vtt"},now)!;
 assert.equal(ready.durationSec,18);
 assert.equal(ready.burnedInCaptions,false);
 assert.equal(ready.src,nfl.VQ_HOME_PODCAST_NFL_MEDIA);
 assert.equal(currentHomePodcast({...nfl,VQ_HOME_PODCAST_NFL_BURNED_IN:"1"},now)?.burnedInCaptions,true);
});
test("exact host, bucket, identity, URL and validity are fail closed",()=>{
 for(const media of [
  base+"other.mp4", base+"hazie-nfl-b583cc41.mp4", base+"x/../hazie-nba-f4e4cc96.mp4",
  base+"hazie-nba-f4e4cc96.mp4?token=bad", base+"hazie-nba-f4e4cc96.mp4#fragment",
  base+"%68azie-nba-f4e4cc96.mp4", "http://"+base.slice(8)+"hazie-nba-f4e4cc96.mp4",
  "https://other.test/hazie-nba-f4e4cc96.mp4",
 ]) assert.equal(currentHomePodcast({...env,VQ_HOME_PODCAST_NBA_MEDIA:media},now),null,media);
 for(const patch of [
  {VQ_HOME_PODCAST_ASSET_BASE:"https://other.test/"},
  {VQ_HOME_PODCAST_APPROVED_AT:"2026-12-30T00:00:00Z"},
  {VQ_HOME_PODCAST_EXPIRES_AT:"2026-12-29T00:00:00Z"},
  {VQ_HOME_PODCAST_EXPIRES_AT:"2027-02-30T00:00:00Z"},
  {VQ_HOME_PODCAST_NBA_CAPTIONS:base+"hazie-nfl-b583cc41.vtt"},
 ]) assert.equal(currentHomePodcast({...env,...patch},now),null);
 assert.equal(currentHomePodcast(env,NaN),null);
});
test("real Home route supplies the server-approved clip, not a fixture",()=>{
 const page=readFileSync("src/app/page.tsx","utf8");
 const home=readFileSync("src/components/home3/home3.tsx","utf8");
 assert.match(page,/currentHomePodcast\(process\.env\)/);
 assert.equal((page.match(/<Home3Experience[^>]*clip=\{clip\}/g)||[]).length,3);
 assert.match(home,/clip=\{clip\}/);
 assert.match(home,/<PodcastHero clip=\{clip\}/);
 const burgundy = home.slice(home.indexOf("if (burgundyPreview)\n    // Podcast-first Home"), home.indexOf("</footer>",home.indexOf("if (burgundyPreview)\n    // Podcast-first Home")));
 assert.match(burgundy,/<Board/);
 assert.doesNotMatch(burgundy,/hp-more|NhlScorerSection|SoccerSection|PlayerLines|StreakList/);
});

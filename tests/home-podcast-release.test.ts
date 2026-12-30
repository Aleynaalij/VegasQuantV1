import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { currentHomePodcast, currentHomePodcastList } from "../src/lib/home-podcast-release";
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
 assert.equal(nba.title,"Hazie Thoughts × High Codes · NBA");
 assert.equal(nba.show,"High Codes");
 assert.equal(nba.creatorName,"Hazie Thoughts");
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
 assert.equal(ready.title,"Hazie Thoughts × High Codes · NFL");
 assert.equal(ready.burnedInCaptions,false);
 assert.equal(ready.src,nfl.VQ_HOME_PODCAST_NFL_MEDIA);
 assert.equal(currentHomePodcast({...nfl,VQ_HOME_PODCAST_NFL_BURNED_IN:"1"},now)?.burnedInCaptions,true);
});
test("cleaned versions require the exact same-version asset pair",()=>{
 const nba={...env,VQ_HOME_PODCAST_NBA_MEDIA:base+"hazie-nba-6e63b5a6.mp4",VQ_HOME_PODCAST_NBA_POSTER:base+"hazie-nba-6e63b5a6.jpg"};
 assert.equal(currentHomePodcast(nba,now)?.durationSec,26.8);
 assert.equal(currentHomePodcast(nba,now)?.poster,nba.VQ_HOME_PODCAST_NBA_POSTER);
 assert.equal(currentHomePodcast({...nba,VQ_HOME_PODCAST_NBA_POSTER:base+"hazie-nba-f4e4cc96.jpg"},now),null);
 assert.equal(currentHomePodcast({...env,VQ_HOME_PODCAST_NBA_POSTER:nba.VQ_HOME_PODCAST_NBA_POSTER},now),null);
 assert.equal(currentHomePodcast({...nba,VQ_HOME_PODCAST_NBA_CAPTIONS:base+"hazie-nba-f4e4cc96.vtt"},now),null);
 assert.equal(currentHomePodcast({...nba,VQ_HOME_PODCAST_NBA_CAPTIONS:base+"hazie-nba-6e63b5a6.vtt"},now)?.burnedInCaptions,true);
 const nfl={...env,VQ_HOME_PODCAST_ACTIVE:"nfl",VQ_HOME_PODCAST_NFL_MEDIA:base+"hazie-nfl-fe5ddaaa.mp4",VQ_HOME_PODCAST_NFL_POSTER:base+"hazie-nfl-fe5ddaaa.jpg"};
 assert.equal(currentHomePodcast(nfl,now),null);
 assert.equal(currentHomePodcast({...nfl,VQ_HOME_PODCAST_NFL_CAPTIONS:base+"hazie-nfl-b583cc41.vtt"},now),null);
 assert.equal(currentHomePodcast({...nfl,VQ_HOME_PODCAST_NFL_CAPTIONS:base+"hazie-nfl-fe5ddaaa.vtt"},now)?.durationSec,18);
 assert.equal(currentHomePodcast({...nfl,VQ_HOME_PODCAST_NFL_BURNED_IN:"1"},now)?.durationSec,18);
});
test("subtitle-background corrected NFL version requires its own poster and only burned-in captions",()=>{
 const nfl={...env,VQ_HOME_PODCAST_ACTIVE:"nfl",VQ_HOME_PODCAST_NFL_MEDIA:base+"hazie-nfl-14da26c0.mp4",
  VQ_HOME_PODCAST_NFL_POSTER:base+"hazie-nfl-14da26c0.jpg",VQ_HOME_PODCAST_NFL_BURNED_IN:"1"};
 const clip=currentHomePodcast(nfl,now)!;
 assert.equal(clip.src,nfl.VQ_HOME_PODCAST_NFL_MEDIA);
 assert.equal(clip.poster,nfl.VQ_HOME_PODCAST_NFL_POSTER);
 assert.equal(clip.durationSec,18);
 assert.equal(clip.burnedInCaptions,true);
 assert.equal(clip.captionsSrc,undefined);
 for(const patch of [
  {VQ_HOME_PODCAST_NFL_BURNED_IN:undefined},
  {VQ_HOME_PODCAST_NFL_BURNED_IN:"0"},
  {VQ_HOME_PODCAST_NFL_POSTER:undefined},
  {VQ_HOME_PODCAST_NFL_POSTER:base+"hazie-nfl-fe5ddaaa.jpg"},
  {VQ_HOME_PODCAST_NFL_POSTER:base+"hazie-nfl-b583cc41.jpg"},
  {VQ_HOME_PODCAST_NFL_POSTER:"https://other.test/hazie-nfl-14da26c0.jpg"},
  {VQ_HOME_PODCAST_NFL_CAPTIONS:base+"hazie-nfl-14da26c0.vtt"},
  {VQ_HOME_PODCAST_NFL_CAPTIONS:base+"hazie-nfl-fe5ddaaa.vtt"},
  {VQ_HOME_PODCAST_NFL_MEDIA:base+"hazie-nfl-14da26c1.mp4"},
  {VQ_HOME_PODCAST_EXPIRES_AT:"2026-12-29T00:00:00Z"},
 ]) assert.equal(currentHomePodcast({...nfl,...patch},now),null,JSON.stringify(patch));
 const playlist={...nfl,VQ_HOME_PODCAST_ACTIVE:"nba",VQ_HOME_PODCAST_PLAYLIST:"1"};
 assert.deepEqual(currentHomePodcastList(playlist,now).map(c=>c.src),[env.VQ_HOME_PODCAST_NBA_MEDIA,nfl.VQ_HOME_PODCAST_NFL_MEDIA]);
 assert.equal(currentHomePodcastList({...playlist,VQ_HOME_PODCAST_NFL_CAPTIONS:base+"hazie-nfl-14da26c0.vtt"},now).length,1);
 assert.equal(currentHomePodcastList({...playlist,VQ_HOME_PODCAST_EXPIRES_AT:"2026-12-29T00:00:00Z"},now).length,0);
 for(const old of ["hazie-nfl-b583cc41","hazie-nfl-fe5ddaaa"]) {
  const rollback={...nfl,VQ_HOME_PODCAST_NFL_MEDIA:base+old+".mp4",VQ_HOME_PODCAST_NFL_POSTER:base+old+".jpg"};
  assert.equal(currentHomePodcast(rollback,now)?.src,rollback.VQ_HOME_PODCAST_NFL_MEDIA);
 }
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
test("owner-enabled playlist is NBA first and suppresses unverified NFL",()=>{
 const enabled={...env,VQ_HOME_PODCAST_PLAYLIST:"1",VQ_HOME_PODCAST_NBA_MEDIA:base+"hazie-nba-6e63b5a6.mp4",VQ_HOME_PODCAST_NFL_MEDIA:base+"hazie-nfl-fe5ddaaa.mp4",VQ_HOME_PODCAST_NBA_POSTER:base+"hazie-nba-6e63b5a6.jpg",VQ_HOME_PODCAST_NFL_POSTER:base+"hazie-nfl-fe5ddaaa.jpg"};
 assert.equal(currentHomePodcastList(enabled,now).length,1);
 const verified={...enabled,VQ_HOME_PODCAST_NFL_BURNED_IN:"1"};
 const list=currentHomePodcastList(verified,now);
 assert.deepEqual(list.map(c=>c.durationSec),[26.8,18]);
 assert.deepEqual(list.map(c=>c.src),[verified.VQ_HOME_PODCAST_NBA_MEDIA,verified.VQ_HOME_PODCAST_NFL_MEDIA]);
 assert.equal(currentHomePodcastList({...verified,VQ_HOME_PODCAST_PLAYLIST:"0"},now).length,1);
 assert.equal(currentHomePodcastList({...verified,VQ_HOME_PODCAST_NBA_MEDIA:""},now).length,0);
 assert.equal(currentHomePodcastList({...verified,VQ_HOME_PODCAST_NFL_POSTER:base+"hazie-nfl-b583cc41.jpg"},now).length,1);
 assert.equal(currentHomePodcastList({...verified,VQ_HOME_PODCAST_EXPIRES_AT:"2027-01-04T00:00:00Z"},now).length,2);
 assert.equal(currentHomePodcastList({...verified,VQ_HOME_PODCAST_EXPIRES_AT:"2027-01-04T00:00:01Z"},now).length,0);
 assert.equal(currentHomePodcastList({...verified,VQ_HOME_PODCAST_EXPIRES_AT:"2026-12-29T00:00:00Z"},now).length,0);
 assert.equal(currentHomePodcastList({...verified,VQ_HOME_PODCAST_ACTIVE:"nfl"},now).length,1);
});
test("real Home route supplies the server-approved list, not a fixture",()=>{
 const page=readFileSync("src/app/page.tsx","utf8");
 const home=readFileSync("src/components/home3/home3.tsx","utf8");
 assert.match(page,/currentHomePodcastList\(process\.env\)/);
 assert.equal((page.match(/<Home3Experience[^>]*clips=\{clips\}/g)||[]).length,3);
 assert.match(home,/clip=\{clip\}/);
 assert.match(home,/<PodcastHero clip=\{clip\} clips=\{clips\}/);
 const burgundy = home.slice(home.indexOf("if (burgundyPreview)\n    // Podcast-first Home"), home.indexOf("</footer>",home.indexOf("if (burgundyPreview)\n    // Podcast-first Home")));
 assert.match(burgundy,/<Board/);
 assert.doesNotMatch(burgundy,/hp-more|NhlScorerSection|SoccerSection|PlayerLines|StreakList/);
});

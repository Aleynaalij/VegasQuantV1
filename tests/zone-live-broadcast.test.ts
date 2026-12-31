import test from "node:test";
import assert from "node:assert/strict";
import { currentZoneLiveBroadcast, youtubeVideoId, zoneBroadcastLinks, zoneBroadcastPhase } from "../src/lib/zone-live-broadcast";

const start=Date.parse("2026-12-31T01:15:00Z"), end=Date.parse("2026-12-31T03:15:00Z");
const env={VQ_ZONE_LIVE_ENABLED:"1",VQ_ZONE_YOUTUBE_VIDEO_ID:"VQTEST00001",VQ_ZONE_LIVE_START_AT:"2026-12-31T01:15:00Z",VQ_ZONE_LIVE_END_AT:"2026-12-31T03:15:00Z"};
test("broadcast fails closed by default, before announcement or at expiry, and in isolated staging",()=>{
  assert.equal(currentZoneLiveBroadcast({},start),null);
  assert.equal(currentZoneLiveBroadcast({...env,VQ_ZONE_LIVE_ENABLED:"0"},start),null);
  assert.equal(currentZoneLiveBroadcast({...env,VQ_COMBINED_STAGE_BUILD:"1"},start),null);
  assert.equal(currentZoneLiveBroadcast(env,start-86400001),null);
  assert.equal(currentZoneLiveBroadcast(env,end),null);
  const scheduled=currentZoneLiveBroadcast(env,start-60000)!;
  assert.equal(zoneBroadcastPhase(scheduled,start-60000),"scheduled");
  assert.equal(zoneBroadcastPhase(scheduled,start),"window");
  assert.equal(zoneBroadcastPhase(scheduled,end),"hidden");
  assert.equal(zoneBroadcastPhase(scheduled,NaN),"hidden");
});
test("only canonical 11-character ID and bounded UTC timestamps are accepted",()=>{
  for(const id of ["https://youtu.be/VQTEST00001","VQTEST00001?x=1","../VQTEST000"," VQTEST00001","VQTEST00001\n","VQTEST0000","VQTEST000012"]){
    assert.equal(youtubeVideoId(id),false);assert.equal(zoneBroadcastLinks(id),null);assert.equal(currentZoneLiveBroadcast({...env,VQ_ZONE_YOUTUBE_VIDEO_ID:id},start),null);
  }
  for(const patch of [{VQ_ZONE_LIVE_START_AT:"2026-12-31T01:15:00-05:00"},{VQ_ZONE_LIVE_START_AT:"2026-02-31T01:15:00Z"},{VQ_ZONE_LIVE_END_AT:env.VQ_ZONE_LIVE_START_AT},{VQ_ZONE_LIVE_END_AT:"2027-01-01T03:15:00Z"}])
    assert.equal(currentZoneLiveBroadcast({...env,...patch},start),null);
  assert.deepEqual(zoneBroadcastLinks(env.VQ_ZONE_YOUTUBE_VIDEO_ID),{watch:"https://www.youtube.com/watch?v=VQTEST00001",embed:"https://www.youtube-nocookie.com/embed/VQTEST00001?autoplay=1&playsinline=1"});
});

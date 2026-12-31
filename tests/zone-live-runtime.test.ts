import test from "node:test";
import assert from "node:assert/strict";
import { currentZoneLiveBroadcast, runtimeZoneLiveBroadcast, zoneLiveRuntimeEnabled, zoneBroadcastPhase, scheduledZoneWindow } from "../src/lib/zone-live-broadcast";

const now=Date.parse("2027-01-01T01:15:00Z"),id="VQTEST00001";
test("runtime switch is opt-in and disabled in isolated staging",()=>{
  assert.equal(zoneLiveRuntimeEnabled({}),false);
  assert.equal(zoneLiveRuntimeEnabled({VQ_ZONE_LIVE_RUNTIME_ENABLED:"1"}),true);
  assert.equal(zoneLiveRuntimeEnabled({VQ_ZONE_LIVE_RUNTIME_ENABLED:"1",VQ_COMBINED_STAGE_BUILD:"1"}),false);
  const env={VQ_ZONE_LIVE_ENABLED:"1",VQ_ZONE_YOUTUBE_VIDEO_ID:id,VQ_ZONE_LIVE_START_AT:"2027-01-01T01:15:00Z",VQ_ZONE_LIVE_END_AT:"2027-01-01T03:15:00Z"};
  assert.ok(currentZoneLiveBroadcast(env,now),"existing env pilot stays available when the runtime flag is off");
});
test("only a bounded, sanitized database receipt survives the browser parser",()=>{
  const value={video_id:id,revision:1,starts_at_ms:now+1000,ends_at_ms:now+3600000,checked_at_ms:now};
  const result=runtimeZoneLiveBroadcast(value)!;
  assert.deepEqual(result,{videoId:id,startsAt:now+1000,endsAt:now+3600000,checkedAt:now,serverClock:true,revision:1});
  assert.equal(zoneBroadcastPhase(result,now),"scheduled");
  assert.equal(zoneBroadcastPhase(result,now+1000),"window");
  assert.equal(zoneBroadcastPhase(result,now+3600000),"hidden");
  for(const v of [null,{},[],{...value,revision:0},{...value,revision:"1"},{...value,video_id:"https://evil.invalid"},{...value,checked_at_ms:"123"},{...value,starts_at_ms:NaN},{...value,ends_at_ms:now},{...value,starts_at_ms:now+86400001,ends_at_ms:now+86405000},{...value,ends_at_ms:now+13*3600000}])
    assert.equal(runtimeZoneLiveBroadcast(v),null);
});
test("owner preview accepts only exact UTC and future bounded end",()=>{
  assert.ok(scheduledZoneWindow(id,"2027-01-01T01:15:00Z","2027-01-01T03:15:00Z",now));
  assert.equal(scheduledZoneWindow(id,"2027-01-01T01:15:00-05:00","2027-01-01T03:15:00Z",now),null);
  assert.equal(scheduledZoneWindow(id,"2027-01-01T01:15:00Z","2027-01-01T15:15:00Z",now),null);
  assert.equal(scheduledZoneWindow(id,"2027-01-01T01:00:00Z","2027-01-01T01:15:00Z",now),null);
});

import test from "node:test";
import assert from "node:assert/strict";
import { projectLiveDirectory, projectDirectoryPlayerLease, remainingReceiptMs } from "../src/lib/vq-live-directory-contract.ts";

const now = Date.parse("2027-01-10T17:00:00Z");
const base = {
  occurrenceId: "occ-1", creatorId: "creator-1", showId: "show-1", creatorChannelId: "UC" + "a".repeat(22), showSlug: "test-show", showTitle: "Synthetic Show", creatorName: "Synthetic Creator",
  startsAtMs: now-60_000, endsAtMs: now+60_000, featured: true,
  creatorApproved: true, showPublished: true, occurrencePublished: true, rightsApproved: true, hidden: false,
  state: "scheduled", videoId: "VQTEST00001", sourceRevision: 1,
  privateRightsReference: "fixture-private", adminEmail: "test@example.invalid",
};
const item = (patch: Record<string, unknown> = {}) => projectLiveDirectory([{ ...base, ...patch }], now)?.items[0];
const evidence = { occurrenceId: base.occurrenceId, videoId: base.videoId, sourceRevision: 1,
  observedAtMs: now-1000, source: "approved-operator", status: "live" };

test("schedule is not live proof; explicit exact fresh receipt is required", () => {
  assert.equal(item()?.status, "broadcast-window");
  assert.equal(item({ evidence })?.status, "live");
  for (const patch of [{ observedAtMs:now-30_001 }, { observedAtMs:now+1 }, { observedAtMs:base.startsAtMs-1 },
    { occurrenceId:"wrong" }, { videoId:"VQTEST00002" }, { sourceRevision:2 }, { source:"client" }, { status:"unknown" }]) {
    assert.equal(item({ evidence: {...evidence,...patch} })?.status, "broadcast-window");
  }
  assert.equal(item({ startsAtMs: now+1000, evidence })?.status,"scheduled");
  assert.equal(item({ state:"unavailable", evidence })?.watchUrl,null);
  assert.equal(item({ evidence:{...evidence,status:"unavailable"} })?.status,"unavailable");
});
test("deny unpublished, rights-revoked, hidden, invalid source, canceled and expired rows", () => {
  for (const patch of [{ creatorApproved:false }, { showPublished:false }, { occurrencePublished:false }, { rightsApproved:false },
    { hidden:true }, { hidden:undefined }, { state:"canceled" }, { state:"ended" }, { state:["scheduled"] }, { sourceRevision:0 },
    { videoId:"https://evil.example" }, { endsAtMs:now }, { startsAtMs:NaN }, { endsAtMs:now+13*3600000 },
    { showSlug:"../path" }, { creatorName:" " }, { startsAtMs:now+31*86400000, endsAtMs:now+31*86400000+1000 }]) {
    assert.equal(item(patch),undefined,JSON.stringify(patch));
  }
});
test("only public allowlisted output fields; official canonical watch URL; never an iframe lease", () => {
  assert.deepEqual(Object.keys(item()!).sort(),[
    "creatorId","creatorName","creatorChannelUrl","description","sport","showId","endsAtMs","featured","occurrenceId","showSlug","showTitle","startsAtMs","status","liveValidUntilMs","videoId","sourceRevision","watchUrl",
  ].sort());
  assert.equal(item()?.watchUrl,"https://www.youtube.com/watch?v=VQTEST00001");
});
test("deduplicates fail-closed, rejects invalid/oversize snapshots, and never picks overlapping featured shows", () => {
  assert.equal(projectLiveDirectory([base,{...base,hidden:true}],now),null);
  assert.equal(projectLiveDirectory(null,now),null);
  assert.equal(projectLiveDirectory([],NaN),null);
  assert.equal(projectLiveDirectory(Array(501).fill(base),now),null);
  const collision = projectLiveDirectory([base,{...base,occurrenceId:"occ-2",state:"unavailable"}],now)!;
  assert.equal(collision.items.length,2);
  assert.equal(collision.featured,null);
  const future = {...base,occurrenceId:"occ-2",startsAtMs:base.endsAtMs,endsAtMs:base.endsAtMs+1000};
  const directory = projectLiveDirectory([future,base],now)!;
  assert.deepEqual(directory.items.map(i=>i.occurrenceId),["occ-1","occ-2"]);
  assert.equal(directory.featured?.occurrenceId,"occ-1");
  assert.equal(projectLiveDirectory([future,base],base.endsAtMs)?.featured?.occurrenceId,"occ-2");
});

test("actual receipt expiry, exclusive boundary, shorter window, delayed transport and monotonic clock", () => {
  const live = item({evidence:{...evidence, observedAtMs:now-29_000}})!;
  assert.equal(live.liveValidUntilMs,now+1000);
  assert.equal(remainingReceiptMs(now,live.liveValidUntilMs!,100,600,30_000),500);
  assert.equal(remainingReceiptMs(now,live.liveValidUntilMs!,100,1100,30_000),0);
  assert.equal(remainingReceiptMs(now,live.liveValidUntilMs!,100,1200,30_000),0);
  assert.equal(remainingReceiptMs(now,live.liveValidUntilMs!,100,99,30_000),0);
  assert.equal(remainingReceiptMs(now,now+30_001,100,100,30_000),0);
  assert.equal(item({evidence:{...evidence,observedAtMs:now-30_000}})?.status,"broadcast-window");
  assert.equal(item({endsAtMs:now+500,evidence})?.liveValidUntilMs,now+500);
  assert.equal(item()?.liveValidUntilMs,null);
});
test("canonical creator channel and stable show identities; ambiguity denied including excluded rows", () => {
  assert.equal(item()?.creatorChannelUrl,"https://www.youtube.com/channel/UC"+"a".repeat(22));
  assert.equal(item({creatorChannelId:null})?.creatorChannelUrl,null);
  assert.equal(projectLiveDirectory([{...base,creatorChannelId:"https://evil.example"}],now),null);
  assert.equal(projectLiveDirectory([base,{...base,occurrenceId:"occ-2",showId:"other",hidden:true}],now),null);
  assert.equal(projectLiveDirectory([base,{...base,occurrenceId:"occ-2",showSlug:"other"}],now),null);
  assert.equal(projectLiveDirectory([base,{...base,occurrenceId:"occ-2",creatorId:"other"}],now),null);
  assert.equal(projectLiveDirectory([base,{...base,occurrenceId:"occ-2",creatorName:"other"}],now),null);
  assert.equal(projectLiveDirectory([base,{...base,occurrenceId:"occ-2"}],now)?.items.length,2);
});
test("invalid snapshots are unavailable, not valid empty; legitimate exclusions are empty", () => {
  for (const bad of [null,{}, {...base,hidden:undefined},{...base,showId:"!"},{...base,state:["scheduled"]},{...base,videoId:"bad"}]) {
    assert.equal(projectLiveDirectory([bad],now),null);
    assert.equal(projectLiveDirectory([base,bad],now),null);
  }
  for (const patch of [{hidden:true},{rightsApproved:false},{state:"canceled"},{state:"ended"},{endsAtMs:now},{occurrencePublished:false}]) {
    assert.deepEqual(projectLiveDirectory([{...base,...patch}],now)?.items,[]);
  }
  assert.deepEqual(projectLiveDirectory([],now)?.items,[]);
});
test("independent short playback receipt, current exact binding, explicit age and stop semantics", () => {
  const request = {ageAcknowledged:true,occurrenceId:base.occurrenceId,videoId:base.videoId,sourceRevision:1};
  const receipt = {...request,approved:true,stopped:false,checkedAtMs:now-1000,validUntilMs:now+14_000};
  const lease = (rows:unknown=[base], req:unknown=request, r:unknown=receipt, checked=now) =>
    projectDirectoryPlayerLease(rows,checked,req,r);
  assert.deepEqual(lease(),{occurrenceId:base.occurrenceId,videoId:base.videoId,sourceRevision:1,checkedAtMs:now,validUntilMs:now+14_000});
  assert.equal(lease([base],request,null),null);
  assert.equal(lease([base],{...request,ageAcknowledged:false}),null);
  for(const patch of [{occurrenceId:"other"},{videoId:"VQTEST00002"},{sourceRevision:2}]) {
    assert.equal(lease([base],{...request,...patch}),null);
    assert.equal(lease([base],request,{...receipt,...patch}),null);
  }
  for(const patch of [{approved:false},{stopped:true},{checkedAtMs:now+1},{validUntilMs:now},{validUntilMs:now+14_001}]) {
    assert.equal(lease([base],request,{...receipt,...patch}),null);
  }
  for(const patch of [{rightsApproved:false},{hidden:true},{state:"unavailable"},{sourceRevision:2},{startsAtMs:now+1},{endsAtMs:now}]) {
    assert.equal(lease([{...base,...patch}]),null);
  }
  assert.equal(lease([{...base,evidence:{...evidence,status:"unavailable"}}]),null);
  assert.equal(lease([{...base,endsAtMs:now+500}])?.validUntilMs,now+500);
  assert.equal(lease([base],request,receipt,now+14_000),null);
  assert.equal(remainingReceiptMs(now,now+14_000,100,14_100,15_000),0);
  assert.equal(item({state:"unavailable"})?.videoId,null);
});

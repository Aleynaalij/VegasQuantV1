import test from "node:test";
import assert from "node:assert/strict";
import { projectLiveDirectory } from "../src/lib/vq-live-directory-contract.ts";

const now = Date.parse("2027-01-10T17:00:00Z");
const base = {
  occurrenceId: "occ-1", showSlug: "test-show", showTitle: "Synthetic Show", creatorName: "Synthetic Creator",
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
    "creatorName","endsAtMs","featured","occurrenceId","showSlug","showTitle","startsAtMs","status","watchUrl",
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

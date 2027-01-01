import test from "node:test";
import assert from "node:assert/strict";
import { projectLiveDirectory } from "../src/lib/vq-live-directory-contract";
import {
  displayFor, featuredItem, leaseRemaining, liveRemaining, onGuide, parseDirectory, parseLease, showItems, etWhen, guideDays,
  type LiveDirectory, type Snapshot,
} from "../src/components/vq-live/view-model";
import { createDirectoryRequester, createLeaseRequester, type DirectoryState } from "../src/components/vq-live/requests";
import { vqLiveDirectoryEnabled } from "../src/components/vq-live/flag";
import { FIXTURE_NOW, fixtureServer } from "../src/components/vq-live/fixtures";

const T = Date.parse("2026-12-31T01:00:00Z");
const row = (over: Record<string, unknown> = {}) => ({
  occurrenceId: "o1", creatorId: "c1", showId: "s1", showSlug: "sample-show", showTitle: "Sample Show", creatorName: "Sample Host",
  creatorChannelId: "UC" + "a".repeat(22), description: null, sport: "nba", startsAtMs: T, endsAtMs: T + 3_600_000, featured: true,
  creatorApproved: true, showPublished: true, occurrencePublished: true, rightsApproved: true, hidden: false, state: "scheduled",
  videoId: "VQTEST00001", sourceRevision: 1,
  evidence: { occurrenceId: "o1", videoId: "VQTEST00001", sourceRevision: 1, observedAtMs: T + 60_000, source: "provider", status: "live" }, ...over,
});
const wire = (d: LiveDirectory | null) => JSON.parse(JSON.stringify(d));
const liveDir = (checkedAtMs = T + 70_000) => parseDirectory(wire(projectLiveDirectory([row()], checkedAtMs)))!;

test("a projected directory survives the wire; null, malformed and ambiguous ones are unavailable; [] is empty", () => {
  const d = liveDir();
  assert.equal(d.items.length, 1);
  assert.equal(d.items[0].status, "live");
  assert.equal(d.featured?.occurrenceId, "o1");
  assert.equal(parseDirectory(null), null);
  assert.equal(parseDirectory(undefined), null);
  const empty = parseDirectory(wire(projectLiveDirectory([], T)));
  assert.ok(empty && empty.items.length === 0 && empty.featured === null, "[] is a real empty guide, not unavailable");
  const good = wire(projectLiveDirectory([row()], T + 70_000));
  const bad = (f: (j: any) => void) => { const j = structuredClone(good); f(j); return parseDirectory(j); };
  assert.equal(bad((j) => (j.version = "vq-live-directory/1")), null, "older version");
  assert.equal(bad((j) => (j.items[0].watchUrl = "https://example.com/x")), null, "watch link not the official one");
  assert.equal(bad((j) => (j.items[0].videoId = "bad id")), null, "bad video ID");
  assert.equal(bad((j) => (j.items[0].liveValidUntilMs = j.checkedAtMs + 30_001)), null, "LIVE receipt past 30 s");
  assert.equal(bad((j) => (j.items[0].liveValidUntilMs = null)), null, "LIVE without a receipt");
  assert.equal(bad((j) => (j.items[0].creatorChannelUrl = "https://www.youtube.com/@handle")), null, "channel not canonical");
  assert.equal(bad((j) => j.items.push(j.items[0])), null, "duplicate occurrence");
  assert.equal(bad((j) => (j.featured = { ...j.featured, occurrenceId: "nope" })), null, "featured not on the guide");
  assert.equal(bad((j) => (j.items[0].status = "ended")), null, "unknown status");
});

test("LIVE lasts exactly the receipt, counted from when the request STARTED, latency included", () => {
  const d = liveDir(T + 70_000); // evidence at T+60 s → receipt until T+90 s: 20 s from checkedAt
  const s: Snapshot = { directory: d, requestStartMono: 1_000 };
  const item = d.items[0];
  assert.equal(liveRemaining(s, item, 1_000), 20_000);
  assert.equal(displayFor(s, item, 1_000 + 19_999), "live");
  assert.equal(displayFor(s, item, 1_000 + 20_000), "unknown", "receipt over → Status unknown, never Live");
  // The response took 4 s to arrive: those 4 s are already spent, not re-anchored at arrival.
  assert.equal(liveRemaining(s, item, 5_000), 16_000);
  assert.equal(liveRemaining(s, item, Number.NaN), 0);
  assert.equal(liveRemaining(s, item, 500), 0, "a clock that runs backwards gives nothing");
});

test("statuses map to what a viewer sees; time only moves things the safe way", () => {
  const sched = parseDirectory(wire(projectLiveDirectory([row({ evidence: null, startsAtMs: T + 600_000 })], T)))!;
  const s: Snapshot = { directory: sched, requestStartMono: 0 };
  assert.equal(displayFor(s, sched.items[0], 0), "scheduled");
  assert.equal(displayFor(s, sched.items[0], 600_000), "unknown", "past its start with no evidence");
  assert.equal(onGuide(s, 600_000 + 3_600_000).length, 0, "finished shows leave the guide");
  assert.equal(featuredItem(s, 600_000 + 3_600_000), null);
  const window = parseDirectory(wire(projectLiveDirectory([row({ evidence: null })], T + 5_000)))!;
  assert.equal(displayFor({ directory: window, requestStartMono: 0 }, window.items[0], 0), "unknown", "broadcast window");
  const off = parseDirectory(wire(projectLiveDirectory([row({ state: "unavailable" })], T + 70_000)))!;
  assert.equal(displayFor({ directory: off, requestStartMono: 0 }, off.items[0], 0), "unavailable");
  assert.equal(off.items[0].watchUrl, null);
});

test("late responses are dropped; failures read unavailable; hiding discards", async () => {
  const states: DirectoryState["kind"][] = [];
  let release!: (v: unknown) => void;
  const answers: Array<() => Promise<unknown>> = [
    () => new Promise((r) => { release = r; }), // slow first request
    async () => wire(projectLiveDirectory([], T)), // fast second request: empty
  ];
  let mono = 0;
  const r = createDirectoryRequester(() => answers.shift()!(), () => mono++, (s) => states.push(s.kind));
  const first = r.refresh();
  const second = await r.refresh();
  assert.equal(second, "applied");
  release(wire(projectLiveDirectory([row()], T + 70_000)));
  assert.equal(await first, "late", "the older, slower response must not overwrite the newer one");
  assert.deepEqual(states, ["ready"]);
  const failing = createDirectoryRequester(async () => { throw new Error("network"); }, () => 0, (s) => states.push(s.kind));
  await failing.refresh();
  assert.equal(states.at(-1), "unavailable");
  let hang!: (v: unknown) => void;
  const hidden = createDirectoryRequester(() => new Promise((res) => { hang = res; }), () => 0, (s) => states.push(s.kind));
  const pending = hidden.refresh();
  hidden.discard();
  hang(wire(projectLiveDirectory([row()], T + 70_000)));
  assert.equal(await pending, "late", "nothing is resurrected after the page was hidden");
  assert.equal(states.at(-1), "loading");
});

test("player leases: only for this exact item, at most 15 s, counted from request start", async () => {
  const item = liveDir().items[0];
  const lease = { occurrenceId: "o1", videoId: "VQTEST00001", sourceRevision: 1, checkedAtMs: T + 70_000, validUntilMs: T + 85_000 };
  assert.ok(parseLease(lease, item));
  assert.equal(parseLease({ ...lease, videoId: "VQTEST00009" }, item), null, "other video");
  assert.equal(parseLease({ ...lease, sourceRevision: 2 }, item), null, "other revision");
  assert.equal(parseLease({ ...lease, validUntilMs: T + 85_001 }, item), null, "longer than 15 s");
  assert.equal(parseLease(null, item), null);
  assert.equal(leaseRemaining({ lease, requestStartMono: 100 }, 100 + 14_999), 1);
  assert.equal(leaseRemaining({ lease, requestStartMono: 100 }, 100 + 15_000), 0);
  let mono = 0;
  const seen: unknown[] = [];
  const requester = createLeaseRequester(async (req) => { seen.push(req); return lease; }, () => mono++);
  const got = await requester.request(item);
  assert.ok(got && got !== "late" && got.lease.validUntilMs === lease.validUntilMs);
  assert.deepEqual(seen[0], { occurrenceId: "o1", videoId: "VQTEST00001", sourceRevision: 1, ageAcknowledged: true });
});

test("fixture scenarios run through the real contract", async () => {
  const snap = async (sc: Parameters<typeof fixtureServer>[0]) => {
    const d = parseDirectory(await fixtureServer(sc).load());
    return d && ({ directory: d, requestStartMono: 0 } as Snapshot);
  };
  const guide = (await snap("guide"))!;
  assert.equal(featuredItem(guide, 0)?.showSlug, "sample-late-line");
  assert.equal(displayFor(guide, featuredItem(guide, 0)!, 0), "live");
  assert.ok(!guide.directory.items.some((i) => i.occurrenceId === "ft-0"), "canceled show omitted");
  assert.equal(displayFor(guide, guide.directory.items.find((i) => i.occurrenceId === "pg-1")!, 0), "unknown");
  const stale = (await snap("stale"))!;
  assert.ok(!stale.directory.items.some((i) => displayFor(stale, i, 0) === "live"), "stale evidence never LIVE");
  const expire = (await snap("expire"))!;
  const ll = expire.directory.items.find((i) => i.occurrenceId === "ll-1")!;
  assert.equal(displayFor(expire, ll, 0), "live");
  assert.equal(displayFor(expire, ll, 9_000), "unknown");
  assert.equal(featuredItem((await snap("upnext"))!, 0)?.showSlug, "sample-fight-talk");
  assert.equal(await snap("error"), null);
  assert.equal(await snap("malformed"), null);
  assert.equal((await snap("empty"))!.directory.items.length, 0);
  assert.equal(showItems(guide, "sample-late-line", 0).current?.occurrenceId, "ll-1");
  assert.equal(showItems(guide, "no-such-show", 0).current, null);
  const stop = fixtureServer("stop");
  const item = guide.directory.items.find((i) => i.occurrenceId === "ll-1")!;
  const req = { occurrenceId: item.occurrenceId, videoId: item.videoId!, sourceRevision: 1, ageAcknowledged: true as const };
  assert.ok(parseLease(await stop.leaseSource(req), item), "first lease granted");
  assert.equal(parseLease(await stop.leaseSource(req), item), null, "renewal refused once stopped");
  assert.equal(guideDays(guide.directory.items)[0].label, "Wed, Dec 30", "Eastern days");
  assert.equal(etWhen(FIXTURE_NOW), "Wed, Dec 30 · 8:10 PM ET");
});

test("pages stay off unless explicitly enabled, and always off in the isolated stage build", () => {
  assert.equal(vqLiveDirectoryEnabled({}), false);
  assert.equal(vqLiveDirectoryEnabled({ VQ_LIVE_DIRECTORY_ENABLED: "true" }), false);
  assert.equal(vqLiveDirectoryEnabled({ VQ_LIVE_DIRECTORY_ENABLED: "1" }), true);
  assert.equal(vqLiveDirectoryEnabled({ VQ_LIVE_DIRECTORY_ENABLED: "1", VQ_COMBINED_STAGE_BUILD: "1" }), false);
});

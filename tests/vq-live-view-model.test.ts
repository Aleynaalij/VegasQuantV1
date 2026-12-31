import test from "node:test";
import assert from "node:assert/strict";
import {
  LIVE_EVIDENCE_MAX_AGE_MS, STARTING_GRACE_MS, channelLink, currentOccurrence, displayState, etWhen, featured,
  guideDays, guideRows, watchLink, type LiveOccurrence,
} from "../src/components/vq-live/view-model";
import { vqLiveDirectoryEnabled } from "../src/components/vq-live/flag";
import { FIXTURE_NOW, fixtureDirectory } from "../src/components/vq-live/fixtures";

const start = Date.parse("2026-12-31T01:00:00Z");
const end = start + 2 * 3600_000;
const live = (over: Partial<LiveOccurrence> = {}): LiveOccurrence => ({ id: "o", startsAt: start, endsAt: end, state: "live", videoId: "VQTEST00001", evidenceAt: start + 60_000, ...over });

test("Live only with fresh evidence, inside the window, with a valid video ID", () => {
  assert.equal(displayState(live(), start + 70_000), "live");
  assert.equal(displayState(live(), start + 60_000 + LIVE_EVIDENCE_MAX_AGE_MS + 1), "unknown", "stale evidence");
  assert.equal(LIVE_EVIDENCE_MAX_AGE_MS, 30_000, "matches the VQL-001 contract (#670)");
  assert.equal(displayState(live({ evidenceAt: undefined }), start + 70_000), "unknown", "no evidence");
  assert.equal(displayState(live({ evidenceAt: start + 600_000 }), start + 70_000), "unknown", "evidence from the future");
  assert.equal(displayState(live({ videoId: "bad video!" }), start + 70_000), "unknown", "bad video ID");
  assert.equal(displayState(live({ evidenceAt: start - 60_000 }), start - 30_000), "unknown", "claimed live before the start");
  assert.equal(displayState(live(), end), "ended", "window over");
});

test("scheduled shows read Scheduled, then Starting soon, then Status unknown; never Live", () => {
  const o = live({ state: "scheduled", evidenceAt: undefined });
  assert.equal(displayState(o, start - 1), "scheduled");
  assert.equal(displayState(o, start + 1), "starting");
  assert.equal(displayState(o, start + STARTING_GRACE_MS + 1), "unknown");
});

test("operator states pass through; broken times fail closed", () => {
  for (const state of ["canceled", "unavailable", "unknown", "ended"] as const) assert.equal(displayState(live({ state }), start + 70_000), state);
  assert.equal(displayState(live({ endsAt: start }), start), "unknown");
  assert.equal(displayState(live(), Number.NaN), "unknown");
});

test("links: only an exact YouTube channel address or video ID becomes a link", () => {
  assert.equal(channelLink("https://www.youtube.com/@vq-sample-host"), "https://www.youtube.com/@vq-sample-host");
  assert.equal(channelLink("https://www.youtube.com/channel/UC" + "a".repeat(22)), "https://www.youtube.com/channel/UC" + "a".repeat(22));
  for (const bad of ["http://www.youtube.com/@host", "https://youtube.com/@host", "https://www.youtube.com/@host/live", "https://evil.example/@host", "javascript:alert(1)", undefined])
    assert.equal(channelLink(bad), null, String(bad));
  assert.equal(watchLink("VQTEST00001"), "https://www.youtube.com/watch?v=VQTEST00001");
  assert.equal(watchLink("VQTEST0000"), null);
});

test("guide: Eastern days, soonest first, verified live is featured, else the next show", () => {
  const dir = fixtureDirectory("guide");
  const rows = guideRows(dir, FIXTURE_NOW);
  assert.deepEqual(rows.map((r) => r.occurrence.startsAt), [...rows.map((r) => r.occurrence.startsAt)].sort((a, b) => a - b));
  assert.equal(featured(rows)?.display, "live");
  // 01:10Z on Dec 31 is still Dec 30 in New York.
  assert.equal(guideDays(rows)[0].label, "Wed, Dec 30");
  assert.equal(etWhen(Date.parse("2026-12-31T01:00:00Z")), "Wed, Dec 30 · 8:00 PM ET");
  const stale = guideRows(fixtureDirectory("stale"), FIXTURE_NOW);
  assert.ok(!stale.some((r) => r.display === "live"), "stale evidence never features as live");
  assert.equal(featured(stale)?.display, "scheduled");
  assert.equal(featured(guideRows(fixtureDirectory("empty"), FIXTURE_NOW)), null);
});

test("show page puts the live occurrence in the player, else the next one", () => {
  const [lateLine, fightTalk] = fixtureDirectory("guide").shows;
  assert.equal(currentOccurrence(lateLine, FIXTURE_NOW)?.display, "live");
  assert.equal(currentOccurrence(fightTalk, FIXTURE_NOW)?.occurrence.id, "ft-1");
});

test("pages stay off unless explicitly enabled, and always off in the isolated stage build", () => {
  assert.equal(vqLiveDirectoryEnabled({}), false);
  assert.equal(vqLiveDirectoryEnabled({ VQ_LIVE_DIRECTORY_ENABLED: "true" }), false);
  assert.equal(vqLiveDirectoryEnabled({ VQ_LIVE_DIRECTORY_ENABLED: "1" }), true);
  assert.equal(vqLiveDirectoryEnabled({ VQ_LIVE_DIRECTORY_ENABLED: "1", VQ_COMBINED_STAGE_BUILD: "1" }), false);
});

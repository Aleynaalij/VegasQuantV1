import test from "node:test";
import assert from "node:assert/strict";
import { dailyPublicationPins, isDailyDeskShortcut } from "../src/lib/zone-daily-desks";
import { researchPinsReadState } from "../src/lib/zone-sheet-pins";

test("failed reads are unavailable, never synthetic empty or shortcut cards", () => {
  assert.deepEqual(researchPinsReadState(null, null, "all"), { status: "unavailable", pins: [] });
  assert.deepEqual(researchPinsReadState(null, [], "nba"), { status: "unavailable", pins: [] });
  assert.deepEqual(researchPinsReadState([], null, "nhl"), { status: "unavailable", pins: [] });
  assert.deepEqual(researchPinsReadState([], [], "nba"), { status: "ready", pins: [] });
});

test("partial results use only the successful source, and recovered requests restore both builder shortcuts", () => {
  const nba = researchPinsReadState([], null, "all");
  assert.equal(nba.status, "unavailable");
  assert.deepEqual(nba.pins.map(p => p.href), ["/nba?tab=cheat-sheet"]);
  const nhl = researchPinsReadState(null, [], "all");
  assert.equal(nhl.status, "unavailable");
  assert.deepEqual(nhl.pins.map(p => p.href), ["/nhl?tab=cheat-sheet"]);
  assert.deepEqual(researchPinsReadState([], [], "all"), { status: "ready", pins: [...nba.pins, ...nhl.pins] });
});


test("successful empty and partial shortcut-only reads report zero publications", () => {
  const empty = researchPinsReadState([], [], "all");
  assert.equal(empty.status, "ready");
  assert.deepEqual(dailyPublicationPins(empty.pins), []);
  assert.equal(empty.pins.filter(isDailyDeskShortcut).length, 2);
  const partial = researchPinsReadState(null, [], "all");
  assert.equal(partial.status, "unavailable");
  assert.deepEqual(dailyPublicationPins(partial.pins), []);
  const volume = { id: "posted", title: "NBA 3PT Volume", body: "", sport: "nba", legs: [],
    card: "nba-threes:2026-12-28", created_at: "2026-12-28T18:00:00Z" };
  const mixed = researchPinsReadState([volume], [], "all", new Date("2026-12-28T19:00:00Z"));
  assert.deepEqual(dailyPublicationPins(mixed.pins).map(p => p.href), ["/community?sport=nba&post=posted#post-posted"]);
  assert.equal(mixed.pins.filter(isDailyDeskShortcut).length, 2);
});

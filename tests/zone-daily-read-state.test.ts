import test from "node:test";
import assert from "node:assert/strict";
import { researchPinsReadState } from "../src/lib/zone-sheet-pins";

test("failed reads are unavailable, never synthetic empty or shortcut cards", () => {
  assert.deepEqual(researchPinsReadState(null, null, "all"), { status: "unavailable", pins: [] });
  assert.deepEqual(researchPinsReadState(null, [], "nba"), { status: "unavailable", pins: [] });
  assert.deepEqual(researchPinsReadState([], null, "nhl"), { status: "unavailable", pins: [] });
  assert.deepEqual(researchPinsReadState([], [], "nba"), { status: "ready", pins: [] });
});

test("partial results use only the successful source, and recovered requests restore the existing NHL shortcut", () => {
  assert.deepEqual(researchPinsReadState([], null, "all"), { status: "unavailable", pins: [] });
  const nhl = researchPinsReadState(null, [], "all");
  assert.equal(nhl.status, "unavailable");
  assert.deepEqual(nhl.pins.map(p => p.href), ["/nhl?tab=cheat-sheet"]);
  assert.deepEqual(researchPinsReadState([], [], "all"), { status: "ready", pins: nhl.pins });
});

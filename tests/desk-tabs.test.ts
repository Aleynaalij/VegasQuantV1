import test from "node:test";
import assert from "node:assert/strict";
import { sameQueryBesidesTab, deskTabOrder } from "../src/lib/desk-tabs";

const ids = (...x: string[]) =>
  deskTabOrder(x.map((id) => ({ id }))).map((t) => t.id);

test("every desk's tabs run games, the sport's tool, Research, Replays, Record", () => {
  assert.deepEqual(ids("games", "props", "research", "replays", "record"), [
    "games",
    "props",
    "research",
    "replays",
    "record",
  ]);
  // Given out of order, a desk still renders in the one order.
  assert.deepEqual(ids("record", "research", "games", "scorers"), [
    "games",
    "scorers",
    "research",
    "record",
  ]);
  assert.deepEqual(ids("replays", "research", "games"), [
    "games",
    "research",
    "replays",
  ]);
  assert.deepEqual(ids("research", "fixtures"), ["fixtures", "research"]);
  // Sport tools keep the order the desk gave them.
  assert.deepEqual(ids("fighters", "tonight", "schedule"), [
    "tonight",
    "fighters",
    "schedule",
  ]);
});

test("NHL starts on Prop Finder without reassigning the old schedule and prop URLs", () => {
  assert.deepEqual(
    deskTabOrder([
      { id: "schedule" },
      { id: "games", overview: true }, // Existing ?tab=games is the Prop Finder.
      { id: "shots" },
      { id: "research" },
    ]).map((tab) => tab.id),
    ["games", "schedule", "shots", "research"],
  );
});

test("a desk link switches tabs in place only when it changes nothing but ?tab=", () => {
  assert.equal(sameQueryBesidesTab("?tab=scorers", ""), true);
  assert.equal(
    sameQueryBesidesTab(
      "?league=esp.1&tab=results",
      "?tab=fixtures&league=esp.1",
    ),
    true,
  );
  // The Soccer nav link (/soccer) leaves a chosen competition: it navigates normally.
  assert.equal(sameQueryBesidesTab("", "?league=esp.1"), false);
  assert.equal(
    sameQueryBesidesTab("?tab=results&league=eng.1", "?league=esp.1"),
    false,
  );
});

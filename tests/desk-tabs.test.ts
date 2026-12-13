import test from "node:test";
import assert from "node:assert/strict";
import { deskTabOrder } from "../src/lib/desk-tabs";

const ids = (...x: string[]) => deskTabOrder(x.map((id) => ({ id }))).map((t) => t.id);

test("every desk's tabs run games, the sport's tool, Research, Replays, Record", () => {
  assert.deepEqual(ids("games", "props", "research", "replays", "record"), ["games", "props", "research", "replays", "record"]);
  // Given out of order, a desk still renders in the one order.
  assert.deepEqual(ids("record", "research", "games", "scorers"), ["games", "scorers", "research", "record"]);
  assert.deepEqual(ids("replays", "research", "games"), ["games", "research", "replays"]);
  assert.deepEqual(ids("research", "fixtures"), ["fixtures", "research"]);
  // Sport tools keep the order the desk gave them.
  assert.deepEqual(ids("fighters", "tonight", "schedule"), ["tonight", "fighters", "schedule"]);
});

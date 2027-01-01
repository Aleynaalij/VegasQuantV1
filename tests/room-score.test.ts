import test from "node:test";
import assert from "node:assert/strict";
import { roomScore, roomStatus } from "../src/lib/room-score";

const team = (abbreviation: string, score: number | null) => ({
  abbreviation,
  name: abbreviation,
  score,
  periods: [],
});

test("a room shows the live score once the game is under way, never the older stored one", () => {
  // The audit case: stored 1-0, live 1-1.
  const r = roomScore(
    { away: 1, home: 0 },
    {
      state: "in",
      detail: "2nd 4:12",
      away: team("PIT", 1),
      home: team("TB", 1),
    },
  );
  assert.deepEqual(r, { away: 1, home: 1, status: "Live · 2nd 4:12" });
  const f = roomScore(
    { away: 45, home: 36 },
    {
      state: "post",
      detail: "Final",
      away: team("WSU", 66),
      home: team("UNLV", 58),
    },
  );
  assert.deepEqual(f, { away: 66, home: 58, status: "Final" });
});

test("before the live feed answers, or before the start, the stored score stands", () => {
  assert.deepEqual(roomScore({ away: 2, home: 3 }, null), {
    away: 2,
    home: 3,
    status: null,
  });
  assert.deepEqual(
    roomScore(
      { away: null, home: null },
      {
        state: "pre",
        detail: "7:00 PM",
        away: team("A", null),
        home: team("B", null),
      },
    ),
    { away: null, home: null, status: null },
  );
});

test("when the live feed fails mid-game the header keeps the last live score but no longer calls it live", () => {
  const live = {
    state: "in" as const,
    detail: "2nd 4:12",
    away: team("PIT", 1),
    home: team("TB", 1),
  };
  assert.deepEqual(roomScore({ away: 1, home: 0 }, live, true), {
    away: 1,
    home: 1,
    status: "Feed delayed",
  });
  const final = {
    state: "post" as const,
    detail: "Final",
    away: team("PIT", 2),
    home: team("TB", 1),
  };
  assert.equal(roomScore({ away: 1, home: 0 }, final, true).status, "Final");
});

test("an open AWAITING_FINAL results row never speaks over the live status", () => {
  const live = { status: "STATUS_IN_PROGRESS", completed: false };
  const awaiting = { status: "AWAITING_FINAL" };
  assert.equal(roomStatus(awaiting, "Live · 7:25 - 3rd", live), "Live · 7:25 - 3rd");
  assert.equal(roomStatus(awaiting, null, live), "in progress", "no feed: the stored status, not 'Awaiting the final'");
  assert.equal(roomStatus(awaiting, null, { status: "STATUS_FINAL", completed: true }), "Awaiting the final");
  assert.equal(roomStatus(awaiting, "Final/OT", { status: "STATUS_FINAL", completed: true }), "Final/OT");
});

test("confirmation, conflict and no-result states still come from the results row", () => {
  const done = { status: "STATUS_FINAL", completed: true };
  assert.equal(roomStatus({ status: "FINAL" }, "Final", done), "Final confirmed");
  assert.equal(roomStatus({ status: "CONFIRMING" }, "Final", done), "Final being confirmed");
  assert.equal(roomStatus({ status: "CONFLICT" }, "Final", done), "Sources disagree; not graded");
  assert.equal(roomStatus({ status: "NO_RESULT" }, null, { status: "STATUS_POSTPONED", completed: false }), "No result (postponed or cancelled)");
  assert.equal(roomStatus(null, null, done), "Final");
  assert.equal(roomStatus(null, null, { status: "STATUS_SCHEDULED", completed: false }), "scheduled");
});

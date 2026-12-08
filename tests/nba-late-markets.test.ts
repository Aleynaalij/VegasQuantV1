import assert from "node:assert/strict";
import test from "node:test";
import {
  LATE_CREDIT_FLOOR,
  lateEventDue,
  lateMarkets,
} from "../supabase/functions/nba-sync/cadence";

const H = 3600000,
  M = 60000,
  now = Date.parse("2027-01-10T20:00:00Z");

test("late markets: only within 3 hours of tip, at most every 90 minutes", () => {
  assert.equal(lateEventDue(now + 4 * H, null, now), false);
  assert.equal(lateEventDue(now + 3 * H, null, now), true);
  assert.equal(lateEventDue(now + 2 * H, now - 60 * M, now), false);
  assert.equal(lateEventDue(now + 2 * H, now - 90 * M + 30000, now), true); // cron jitter tolerated
  assert.equal(lateEventDue(now - M, null, now), false); // started
  assert.equal(lateEventDue(NaN, null, now), false);
});

test("late markets stop below the credit floor or when credits are unknown, and never repeat a main market", () => {
  const main = ["player_points", "player_rebounds"];
  assert.deepEqual(lateMarkets(main, LATE_CREDIT_FLOOR), [
    "player_assists",
    "player_threes",
    "player_points_rebounds_assists",
  ]);
  assert.deepEqual(lateMarkets(main, LATE_CREDIT_FLOOR - 1), []);
  assert.deepEqual(lateMarkets(main, null), []);
  assert.deepEqual(lateMarkets([...main, "player_assists"], 9000), [
    "player_threes",
    "player_points_rebounds_assists",
  ]);
});

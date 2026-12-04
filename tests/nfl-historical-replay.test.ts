import assert from "node:assert/strict";
import test from "node:test";
import { historicalReplay, replaySchema } from "../src/lib/game-sim/historical-replay";

test("real and unknown IDs never fall back to fixtures", () => {
  for (const id of ["2024_22_KC_PHI", "fixture-historical-replay", "unknown"])
    assert.equal(historicalReplay(id, false).status, "unavailable");
  assert.equal(historicalReplay("2024_22_KC_PHI", true).status, "unavailable");
});

test("explicit fixture preserves possession and unknown yards", () => {
  const fixture = historicalReplay("fixture-historical-replay", true);
  assert.equal(fixture.status, "fixture");
  if (fixture.status !== "fixture") throw new Error("Expected fixture");
  assert.equal(fixture.events[0].after.possession, "home");
  assert.equal(fixture.events[0].yards, null);
  const corrupt = structuredClone(fixture);
  corrupt.events[1].id = corrupt.events[0].id;
  assert.equal(replaySchema.safeParse(corrupt).success, false);
  corrupt.events[1].id = "fixture-1";
  corrupt.events[1].after.clock_s = 900;
  assert.equal(replaySchema.safeParse(corrupt).success, false);
  corrupt.events[1].after.clock_s = 0;
  corrupt.final_score.home++;
  assert.equal(replaySchema.safeParse(corrupt).success, false);
});

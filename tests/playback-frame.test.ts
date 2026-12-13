import test from "node:test";
import assert from "node:assert/strict";
import {
  frameMs,
  MAX_FRAME_MS,
  START,
  step,
  toggle,
} from "../src/lib/game-sim/playback";

test("a stalled or backgrounded frame advances playback by one capped frame, not to the final", () => {
  const playing = toggle(START, 40);
  const after = step(playing, frameMs(10 * 60_000), 1, 40);
  assert.ok(after.index <= 1, `ran to play ${after.index}`);
  assert.equal(frameMs(10 * 60_000), MAX_FRAME_MS);
  assert.equal(frameMs(-5), 0);
  assert.equal(frameMs(16), 16);
});

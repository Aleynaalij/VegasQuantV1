import test from "node:test";
import assert from "node:assert/strict";
import { boxingPricesAllowed, filterBoxingPrices, verifyBoxingBout } from "../src/lib/boxing-bout-identity";

const row = { id: "697361", home: "Jermall Charlo", away: "Brock Jarvis", starts_at: "2026-12-12T23:30:00-05:00", live: false };
test("corrects only the verified Charlo–Jarvis bout, without mutating the feed row", () => {
  assert.deepEqual(verifyBoxingBout(row), { ...row, home: "Jermell Charlo" });
  assert.equal(row.home, "Jermall Charlo");
  const unrelated = { ...row, id: "697362", away: "Someone else" };
  assert.equal(verifyBoxingBout(unrelated), unrelated);
});
test("holds a reused ID with an unverified opponent, orientation or listed time", () => {
  for (const conflicting of [
    { ...row, away: "Different opponent" }, { ...row, starts_at: "2026-12-13T05:30:00Z" },
    { ...row, home: "Brock Jarvis", away: "Jermall Charlo" },
  ]) assert.equal(verifyBoxingBout(conflicting), null);
});
test("held pregame quotes stay out even if the feed corrects the name or the bout goes live", () => {
  const corrected = { ...row, home: "Jermell Charlo", live: true };
  assert.equal(verifyBoxingBout(corrected)?.home, "Jermell Charlo");
  assert.equal(boxingPricesAllowed(corrected.id), false);
  const safe = { bout_id: "697362" };
  assert.deepEqual(filterBoxingPrices([{ bout_id: row.id }, safe]), [safe]);
});

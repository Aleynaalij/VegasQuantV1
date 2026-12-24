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

const oldDubai = { id: "880001", home: "Nelvie Tiafack", away: "Seun Salami", starts_at: "2026-12-24T12:00:00Z" };
const newDubai = { ...oldDubai, id: "880002", away: "Sergio Sarabia", starts_at: "2026-12-24T15:00:00Z" };
test("Dubai old identity never receives a replacement name or price; new name alone cannot authorize prices", () => {
  assert.equal(verifyBoxingBout(oldDubai), null);
  assert.equal(verifyBoxingBout(newDubai), newDubai);
  assert.equal(boxingPricesAllowed(oldDubai), false);
  assert.equal(boxingPricesAllowed(newDubai), false);
  assert.equal(boxingPricesAllowed({ ...newDubai, away: newDubai.home, home: newDubai.away }), false);
  assert.equal(boxingPricesAllowed({ ...newDubai, id: oldDubai.id }), false);
  // A nearby revised listed start must not silently reopen the held matchup.
  assert.equal(boxingPricesAllowed({ ...newDubai, starts_at: "2026-12-24T23:30:00Z" }), false);
  assert.equal(verifyBoxingBout({ ...oldDubai, starts_at: "2026-12-24T23:30:00Z" }), null);
  const other = { ...oldDubai, starts_at: "2027-02-14T12:00:00Z" };
  assert.equal(verifyBoxingBout(other), other);
  assert.equal(boxingPricesAllowed(other), true);
  const unrelated = { bout_id: "880003" };
  assert.deepEqual(filterBoxingPrices([
    { bout_id: oldDubai.id }, { bout_id: newDubai.id }, unrelated
  ], new Set([unrelated.bout_id])), [unrelated]);
});

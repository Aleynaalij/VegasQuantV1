import assert from "node:assert/strict";
import test from "node:test";
import { createDailyGate, dailyDay, dailyScope, scopedDaily } from "../src/lib/zone-daily-state";

test("daily cards are scoped to account, auth generation, and Eastern day", () => {
  const before = Date.parse("2026-12-29T04:59:59Z");
  assert.equal(dailyDay(before), "2026-12-28");
  assert.equal(dailyDay(before + 1000), "2026-12-29");
  assert.equal(dailyDay(Date.parse("2027-07-01T03:59:59Z")), "2027-06-30");
  assert.equal(dailyDay(Date.parse("2027-07-01T04:00:00Z")), "2027-07-01");
  const first = dailyScope("A", 1, dailyDay(before))!;
  const value: { trivia: string | null; poll: string | null } = { trivia: "A answer", poll: "A vote" };
  const snapshot = { scope: first, value };
  const empty = { trivia: null, poll: null };
  assert.equal(scopedDaily(first, snapshot, empty), value);
  for (const scope of [dailyScope("B", 2, dailyDay(before)), dailyScope("A", 3, dailyDay(before)), dailyScope("A", 1, dailyDay(before + 1000)), null])
    assert.deepEqual(scopedDaily(scope, snapshot, empty), empty);
});

test("newest read wins; writes invalidate all older reads, including two concurrent writes", () => {
  const gate = createDailyGate(() => true);
  const old = gate.beginRead()!, latest = gate.beginRead()!;
  assert.equal(old(), false); assert.equal(latest(), true);
  const a = gate.beginWrite()!, b = gate.beginWrite()!;
  assert.equal(latest(), false); assert.equal(gate.beginRead(), null);
  assert.equal(a.live(), true); assert.equal(b.live(), true);
  a.end(); a.end();
  assert.equal(a.live(), false); assert.equal(b.live(), true);
  assert.equal(gate.beginRead(), null);
  b.end();
  assert.equal(gate.beginRead()!(), true);
});

test("old account/day or closed component rejects all outstanding reads and writes", () => {
  let current = true;
  const gate = createDailyGate(() => current);
  const read = gate.beginRead()!, write = gate.beginWrite()!;
  current = false;
  assert.equal(read(), false);
  assert.equal(write.live(), false);
  assert.equal(gate.beginRead(), null);
  assert.equal(gate.beginWrite(), null);
  gate.close();
  current = true;
  assert.equal(write.live(), false);
  assert.equal(gate.beginRead(), null);
  write.end();
});

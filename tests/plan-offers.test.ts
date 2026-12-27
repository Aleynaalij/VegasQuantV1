import test from "node:test";
import assert from "node:assert/strict";
import { formatPlanPrice, parsePlanOffers } from "../src/lib/plan-offers";

const monthly = {
  plan: "monthly",
  amount: 999,
  recurring: true,
  expires_at: null,
};
const full = {
  plan: "full",
  amount: 2000,
  recurring: false,
  expires_at: "2027-02-16T12:00:00.000Z",
};
const read = (quotes: unknown[], enabled = true) =>
  parsePlanOffers({ quotes, enabled, mode: "live" });
test("display preserves quote cents, cadence and season expiry", () => {
  assert.deepEqual(read([full, monthly]).quotes, [full, monthly]);
  assert.equal(formatPlanPrice(monthly.amount), "$9.99");
  assert.equal(formatPlanPrice(full.amount), "$20.00");
  assert.deepEqual(read([monthly], false).quotes, [monthly]);
  assert.deepEqual(read([], false).quotes, []);
});
test("broken prices do not look like valid checkout offers", () => {
  for (const q of [
    [],
    [null],
    [monthly, monthly],
    [{ ...monthly, amount: -1 }],
    [{ ...monthly, recurring: false }],
    [{ ...full, expires_at: "bad" }],
    [{ ...monthly, expires_at: "2027-02-16T12:00:00.000Z" }],
  ]) {
    assert.throws(() => read(q));
  }
  assert.throws(() =>
    parsePlanOffers({ quotes: [monthly], enabled: "true", mode: "live" }),
  );
  assert.throws(() =>
    parsePlanOffers({ quotes: [monthly], enabled: true, mode: "unset" }),
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import { categoryLabel } from "../src/lib/contract-intelligence";

test("an incentive row without a stat key labels itself instead of crashing the NFL tracker", () => {
  assert.deepEqual(categoryLabel(undefined), { label: "Incentive", unit: "" });
  assert.deepEqual(categoryLabel(null), { label: "Incentive", unit: "" });
  assert.equal(categoryLabel("passing_yards").label.length > 0, true);
  assert.equal(categoryLabel("pass_deflections").label, "Pass deflections");
});

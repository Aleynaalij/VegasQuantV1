import { test } from "node:test";
import assert from "node:assert/strict";
import { boxingReviewedResults, DUBAI_RESULTS_SOURCE } from "../src/lib/boxing-reviewed-events";
test("reviewed Dubai results contain 14 distinct actual bouts, dated and attributed", () => {
  const rows = boxingReviewedResults(Date.parse("2026-12-26T12:00:00Z"));
  assert.equal(rows.length, 14);
  assert.equal(new Set(rows.map(r => r.title)).size, 14);
  assert.ok(rows.every(r => r.date === "2026-12-24" && r.url === DUBAI_RESULTS_SOURCE));
  assert.equal(rows[0].title, "Cédric Doumbé def. Jake Paul · KO");
  assert.ok(rows.some(r => r.title === "Alistair Overeem def. Errol Zimmerman · KO"));
  assert.ok(rows.some(r => r.title === "Jhan Carlos Ubarnes def. Avious Griffin · UD"));
  assert.ok(!rows.some(r => r.title.includes("Manuwa")));
});
test("reviewed outcomes never leak into pre-review historical contexts", () => {
  assert.deepEqual(boxingReviewedResults(Date.parse("2026-12-24T23:00:00Z")), []);
  assert.deepEqual(boxingReviewedResults(NaN), []);
});

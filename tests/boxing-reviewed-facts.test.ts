import assert from "node:assert/strict";
import { test } from "node:test";
import { boxingCalendarWithReviewedCard, reviewedBoxingRecords, JAN9_CARD_SOURCE } from "../src/lib/boxing-reviewed-facts";
const now = Date.parse("2026-12-26T12:00:00Z");
test("Jan 9 official named bouts supplement the existing calendar without TBA or duplicate pairs", () => {
  const espn = { title: "Skye Falzon vs. Amanda Serrano", date: "2027-01-09", detail: "San Juan, Puerto Rico", url: "https://www.espn.com/" };
  const rows = boxingCalendarWithReviewedCard([espn], now);
  assert.equal(rows.length, 8);
  assert.ok(rows.every(r => r.url === JAN9_CARD_SOURCE && !r.title.includes("TBA")));
  assert.ok(rows.some(r => r.title === "Adelaida Ruiz vs. LeAnna Cruz"));
  assert.ok(rows.some(r => r.title === "Juanmita Lopez vs. Mario Hernandez"));
  assert.deepEqual(boxingCalendarWithReviewedCard([], Date.parse("2027-01-10T04:00Z")), []);
});
test("conflicting newer calendar rows are not overwritten", () => {
  const conflict = { title: "Oscar Collazo vs. Other Opponent", date: "2027-01-09", detail: "San Juan", url: "https://www.espn.com/" };
  const rows = boxingCalendarWithReviewedCard([conflict], now);
  assert.ok(rows.includes(conflict));
  assert.ok(!rows.some(r => r.title.includes("Joey Canoy")));
});
test("dated promoter records require exact fighter identity and distinguish disciplines", () => {
  assert.equal(reviewedBoxingRecords("Skye Falzon")[0].record, "12–2–0");
  assert.equal(reviewedBoxingRecords("Devin Haney")[0].record, "34–0 · 15 KOs");
  assert.deepEqual(reviewedBoxingRecords("Cedric Doumbe").map(r => r.discipline), ["Professional boxing", "MMA", "Kickboxing"]);
  assert.deepEqual(reviewedBoxingRecords("Doumbe"), []);
});

test("cross-date rescheduling or substitution suppresses the conflicting reviewed pairing", () => {
  for (const title of ["Amanda Serrano vs. Skye Falzon", "Skye Falzon vs. Replacement"]) {
    const row = {title, date:"2027-01-16", detail:"San Juan", url:"https://www.espn.com/"};
    const rows = boxingCalendarWithReviewedCard([row], now);
    assert.ok(rows.includes(row));
    assert.ok(!rows.some(r => r.date === "2027-01-09" && r.title.includes("Falzon")));
  }
});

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
test("surname, full name and folded query discover the same dated evidence without changing identities", () => {
  for (const [surname, full, tally] of [
    ["Falzon", "Skye Falzon", "12–2–0"],
    ["Haney", "Devin Haney", "34–0 · 15 KOs"],
  ]) {
    const rows = reviewedBoxingRecords(full);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].name, full);
    assert.equal(rows[0].record, tally);
    assert.deepEqual(reviewedBoxingRecords(surname), rows);
    assert.deepEqual(reviewedBoxingRecords(surname.toUpperCase()), rows);
    assert.ok(rows[0].date && rows[0].source && rows[0].url.startsWith("https://"));
  }
  const doumbe = reviewedBoxingRecords("Cedric Doumbe");
  assert.deepEqual(doumbe.map(r => r.discipline), ["Professional boxing", "MMA", "Kickboxing"]);
  for (const query of ["Doumbe", "DOUMBÉ", "Cédric Doumbé"]) {
    assert.deepEqual(reviewedBoxingRecords(query), doumbe);
  }
  assert.ok(doumbe.every(r => r.name === "Cédric Doumbé"));
});
test("broad discovery retains distinct full identities and rejects blank or unrelated names", () => {
  const broad = reviewedBoxingRecords("a");
  assert.deepEqual(broad.map(r => r.name), ["Skye Falzon", "Devin Haney"]);
  assert.equal(new Set(broad.map(r => r.name + "|" + r.discipline)).size, broad.length);
  assert.deepEqual(reviewedBoxingRecords("de").map(r => r.name), ["Devin Haney"]);
  assert.deepEqual(reviewedBoxingRecords("d").map(r => r.name), ["Devin Haney", "Cédric Doumbé", "Cédric Doumbé", "Cédric Doumbé"]);
  for (const query of ["", "  ", "!!!", "David Haney", "Skyler Falzon", "unknown boxer"]) {
    assert.deepEqual(reviewedBoxingRecords(query), []);
  }
});

test("cross-date rescheduling or substitution suppresses the conflicting reviewed pairing", () => {
  for (const title of ["Amanda Serrano vs. Skye Falzon", "Skye Falzon vs. Replacement"]) {
    const row = {title, date:"2027-01-16", detail:"San Juan", url:"https://www.espn.com/"};
    const rows = boxingCalendarWithReviewedCard([row], now);
    assert.ok(rows.includes(row));
    assert.ok(!rows.some(r => r.date === "2027-01-09" && r.title.includes("Falzon")));
  }
});

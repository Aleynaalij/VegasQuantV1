import test from "node:test";
import assert from "node:assert/strict";
import {
  boxingGroups,
  relatedCoverage,
  researchQuery,
} from "../src/lib/fight-research";
const a = {
  date: "2027-01-03",
  detail: "London",
  title: "One vs. Two",
  url: "https://example.com",
};
const b = { ...a, title: "Three vs. Four" };
test("different venues and dates stay separate, an undercard match finds the whole listing", () => {
  const rows = [
    a,
    b,
    a,
    { ...a, detail: "Glasgow" },
    { ...a, date: "2027-01-04" },
  ];
  assert.deepEqual(
    boxingGroups(rows, "").map((g) => g.length),
    [2, 1, 1],
  );
  assert.deepEqual(boxingGroups(rows, "four"), [[a, b]]);
  assert.deepEqual(boxingGroups(rows, "none"), []);
});
test("profile text matches keep distinct fights on the same URL and skip duplicate stories", () => {
  const data = {
    profiles: [],
    calendar: [a, { ...b, title: "One vs. Four" }],
    news: [b, a],
    results: [b],
  };
  assert.equal(relatedCoverage(data, "one").length, 2);
  assert.equal(relatedCoverage(data, "three").length, 1);
  assert.equal(relatedCoverage(data, "wo").length, 0);
  assert.equal(relatedCoverage(data, "ore").length, 0);
  assert.equal(researchQuery("Tank Davis", true), "Gervonta Davis");
  assert.equal(researchQuery("Tank", false), "Tank");
});

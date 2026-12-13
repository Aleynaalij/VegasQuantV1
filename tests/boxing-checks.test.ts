import test from "node:test";
import assert from "node:assert/strict";
import { fighterChecks } from "../src/lib/boxing-checks";

const NOW = Date.parse("2026-12-13T12:00:00Z");
const rec = (wins: number, losses: number, ko: number | null = 0) => ({
  wins,
  losses,
  draws: 0,
  ko,
  nc: 0,
});

test("a consistent, recent profile raises nothing", () => {
  const p = {
    record: rec(28, 3, 18),
    fights: [
      { no: 31, date: "2026-07-26", record: "28–3" },
      { no: 30, date: "2026-04-04", record: "27–3" },
    ],
  };
  assert.deepEqual(fighterChecks(p, NOW), []);
});

test("more KOs than wins is flagged as a wrong record", () => {
  const out = fighterChecks({ record: rec(0, 0, 2), fights: [] }, NOW);
  assert.ok(
    out.some((s) => /KO count \(2\) is higher than wins \(0\)/.test(s)),
  );
  assert.ok(out.some((s) => /no fight-by-fight table/.test(s)));
});

test("a latest fight over 18 months old is flagged with its month", () => {
  const out = fighterChecks(
    {
      record: rec(20, 1),
      fights: [{ no: 21, date: "2023-03-04", record: "20–1" }],
    },
    NOW,
  );
  assert.deepEqual(out, [
    "Latest fight in the article is from Mar 2023: the record may be out of date",
  ]);
});

test("record and fight table disagreements are both named", () => {
  const out = fighterChecks(
    {
      record: rec(34, 0),
      fights: [{ no: 36, date: "2026-05-31", record: "35–0" }],
    },
    NOW,
  );
  assert.ok(
    out.includes("Record 34-0-0 doesn't match the latest fight row (35-0-0)"),
  );
  assert.ok(
    out.includes(
      "The fight table lists 36 fights but the record adds up to 34",
    ),
  );
});

test("photo-only matches and missing data raise nothing", () => {
  assert.deepEqual(fighterChecks(null, NOW), []);
  assert.deepEqual(fighterChecks({}, NOW), []);
});

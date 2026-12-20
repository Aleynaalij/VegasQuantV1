import test from "node:test";
import assert from "node:assert/strict";
import { boxStats, readStats } from "../supabase/functions/competition-sync/stats";

const side = (homeAway: string, shots: unknown, onTarget: unknown) => ({
  homeAway,
  statistics: [
    { name: "totalShots", displayValue: shots },
    { name: "shotsOnTarget", displayValue: onTarget },
    { name: "foulsCommitted", displayValue: "11" },
  ],
});
const event = (competitors: unknown[], details: unknown[] = []) => ({
  id: "700001",
  competitions: [{ competitors, details }],
});

test("team shots and on-target counts come from the scoreboard, home and away by side", () => {
  assert.deepEqual(
    boxStats(event([side("away", "9", "3"), side("home", "15", "6")], [{ yellowCard: true }])),
    { hs: 15, as: 9, hst: 6, ast: 3, red: false },
  );
  assert.equal(boxStats(event([side("home", "15", "6"), side("away", "9", "3")], [{ redCard: true }])).red, true);
});

test("a missing, partial or impossible shot line is a gap, never zero", () => {
  const gap = { hs: null, as: null, hst: null, ast: null, red: false };
  for (const e of [
    event([side("home", "15", "6")]),
    event([side("home", "15", "6"), side("away", "", "3")]),
    event([side("home", "15", "6"), side("away", "9", null)]),
    event([side("home", "4", "6"), side("away", "9", "3")]),
    event([side("home", "0", "0"), side("away", "0", "0")]),
    event([side("home", "1.5", "1"), side("away", "9", "3")]),
    event([side("home", "15", "6"), side("home", "9", "3")]),
    { competitions: [] },
    null,
  ])
    assert.deepEqual(boxStats(e), gap);
  // A duplicated statistic is ambiguous: no shots for that match.
  const dup = side("home", "15", "6");
  dup.statistics.push({ name: "totalShots", displayValue: "16" });
  assert.deepEqual(boxStats(event([dup, side("away", "9", "3")])), gap);
});

test("stored stats are re-checked before the model reads them", () => {
  assert.deepEqual(readStats({ hs: 15, as: 9, hst: 6, ast: 3, red: true }), { hs: 15, as: 9, hst: 6, ast: 3, red: true });
  for (const bad of [undefined, null, {}, { hs: "15", as: 9, hst: 6, ast: 3 }, { hs: 15, as: 9, hst: 16, ast: 3 }, { hs: -1, as: 9, hst: 0, ast: 3 }])
    assert.deepEqual(readStats(bad), { hs: null, as: null, hst: null, ast: null, red: false });
  assert.equal(readStats({ red: "yes" }).red, false);
});

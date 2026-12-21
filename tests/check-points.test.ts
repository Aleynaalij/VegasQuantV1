import assert from "node:assert/strict";
import test from "node:test";
import {
  defenseHistory,
  pointsDefenseContext,
  threshold,
  type PointSample,
  type DefenseGame,
} from "../src/lib/check-points";

const date = (d: number) => new Date(Date.UTC(2026, 11, d, 19)).toISOString();
const dates = (d: number) => date(d).slice(0, 10);
const samples: PointSample[] = [10, 20, 25, 5, 20, null].map((pts, i) => ({
  at: date(i + 1),
  available: date(i + 1),
  opponentTeam: "Team",
  min: 30,
  pts,
}));
const tiers = new Map(
  samples
    .concat({ ...samples[0], at: date(10) })
    .map((s) => [s.at.slice(0, 10), new Map([["Team", "Strong" as const]])]),
);
test("threshold does not coerce blanks and preserves whole points", () => {
  for (const s of ["", "  ", "-1", "1e4", "Infinity"])
    assert.equal(threshold(s), null);
  assert.equal(threshold("20"), 20);
  assert.equal(threshold("20.5"), 20.5);
});
test("comparable games exclude missing, late and same Eastern day results, count pushes", () => {
  const c = pointsDefenseContext(
    [
      ...samples,
      { ...samples[0], available: date(11) },
      { ...samples[0], at: date(10), available: date(10) },
    ],
    tiers,
    "Team",
    date(10),
    20,
  );
  assert.deepEqual(c.splits.Strong, {
    games: 5,
    average: 16,
    overs: 1,
    pushes: 2,
  });
  assert.equal(c.rate, 16 / 30);
  assert.equal(
    pointsDefenseContext(samples, tiers, "Team", date(10), 12.5).rate,
    c.rate,
  );
  const sparse = pointsDefenseContext(samples, new Map(), "Team", date(10), 20);
  assert.equal(sparse.rate, null);
  assert.ok(sparse.baselineRate);
  assert.equal(
    pointsDefenseContext(samples.slice(0, 4), tiers, "Team", date(10), 20)
      .baselineRate,
    null,
  );
});
test("tiers cannot consume unrecorded results or results from the target day", () => {
  const games: DefenseGame[] = [];
  for (let i = 0; i < 10; i++)
    for (let j = 1; j <= 5; j++)
      games.push({
        id: i + "-" + j,
        away: "A" + i,
        home: "H" + i,
        tipoff: date(j),
        available: date(j === 5 ? 7 : j),
        awayPoints: 90 + i,
        homePoints: 111 + i,
        possessions: 100,
      });
  const h = defenseHistory(games, [date(6), date(7), date(8)]);
  assert.equal(h.get(dates(6))?.size, 0);
  assert.equal(h.get(dates(7))?.size, 0);
  assert.equal(h.get(dates(8))?.get("H0"), "Strong");
});

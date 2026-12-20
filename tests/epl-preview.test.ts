import test from "node:test";
import assert from "node:assert/strict";
import { forecast, evaluate, SHRINK } from "../scripts/research/epl-preview";
import { PARAMS } from "../supabase/functions/soccer-paper/model";
const day = 86400000;
const rows = Array.from({ length: 360 }, (_, i) => ({
  kickoff: i * day,
  home: i % 2 ? "A" : "B",
  away: i % 2 ? "B" : "A",
  hg: i % 3,
  ag: i % 4,
  hs: null,
  as: null,
  hst: null,
  ast: null,
  homeXI: [],
  awayXI: [],
  red: false,
}));
test("Unknown clubs and thin history produce no call", () => {
  assert.equal(forecast(rows, "A", "C", 361 * day), null);
  assert.equal(forecast(rows.slice(0, 25), "A", "B", 361 * day), null);
});
test("Match probabilities normalize and exclude same-day and later results", () => {
  const f = forecast(rows, "A", "B", 350 * day + 500)!;
  assert.deepEqual(f, forecast(rows.slice(0, 350), "A", "B", 350 * day));
  assert.equal(f.n, 350);
  assert.ok(Math.abs(f.p.reduce((a, b) => a + b, 0) - 1) < 1e-10);
  assert.ok([...f.p, f.btts, f.over].every((x) => x > 0 && x < 1));
});
// League rate over the 365 days before day 350 (+1/+2), as forecast() pulls toward it.
const rate = (hit: (m: (typeof rows)[number]) => boolean) => {
  const year = rows.filter((m) => m.kickoff < 350 * day);
  return (year.filter(hit).length + 1) / (year.length + 2);
};
const unshrink = (v: number, w: number, base: number) => (v - (1 - w) * base) / w;
test("Over 1.5 adds exactly 2–0, adjusted 1–1 and 0–2 to Over 2.5", () => {
  const f = forecast(rows, "A", "B", 350 * day)!;
  const { h, a } = f;
  const two = Math.exp(-h - a) *
    (h ** 2 / 2 + h * a * (1 - PARAMS.rho) + a ** 2 / 2);
  const over = unshrink(f.over, SHRINK.over, rate((m) => m.hg + m.ag >= 3));
  const over15 = unshrink(f.over15, SHRINK.over15, rate((m) => m.hg + m.ag >= 2));
  assert.ok(over < over15 && over15 <= 1 && f.over < f.over15);
  assert.ok(Math.abs(over15 - over - two) < 1e-10);
});
test("Goals markets sit between the scoreline grid and the league's own rate", () => {
  const f = forecast(rows, "A", "B", 350 * day)!;
  const cases: [number, number, number][] = [
    [f.over, SHRINK.over, rate((m) => m.hg + m.ag >= 3)],
    [f.over15, SHRINK.over15, rate((m) => m.hg + m.ag >= 2)],
    [f.btts, SHRINK.btts, rate((m) => m.hg > 0 && m.ag > 0)],
  ];
  for (const [v, w, base] of cases) {
    const raw = unshrink(v, w, base);
    assert.ok(raw > 0 && raw < 1);
    assert.ok(Math.min(raw, base) - 1e-12 <= v && v <= Math.max(raw, base) + 1e-12);
  }
  // Home, draw and away are not pulled: they still sum to one from the grid alone.
  assert.ok(Math.abs(f.p.reduce((x, y) => x + y, 0) - 1) < 1e-10);
  assert.ok(SHRINK.over > 0 && SHRINK.over < 1 && SHRINK.btts > 0 && SHRINK.btts < 1);
});
test("Skipped matches are counted separately", () => {
  const r = evaluate(rows, 299 * day);
  assert.equal(r.skipped, 1);
  assert.equal(r.n, 60);
  assert.ok(Number.isFinite(r.loss));
});

import { research, results } from "../src/lib/epl-research";
import type { SportGame } from "../src/lib/sport-contract";
test("Home and away records use completed scores only, disappear at kickoff and exclude future results", () => {
  const now = Date.parse("2026-12-12T15:00Z");
  const g = {
    sport: "soccer",
    home: { name: "A" },
    away: { name: "B" },
    season: 2026,
    start_time: new Date(now + 3600000).toISOString(),
    status: "SCHEDULED",
  } as SportGame;
  const history = results([
    [now - day, "A", "B", 2, 0, null, null, null, null, false],
    [now - 3 * day, "B", "A", 1, 1, null, null, null, null, false],
    [now + day, "B", "A", 4, 5, null, null, null, null, false],
  ]);
  const r = research(history, g, now)!;
  assert.equal(r.home.venue?.wins, 1);
  assert.equal(r.away.venue?.losses, 1);
  assert.equal(r.home.overall?.draws, 1);
  assert.equal(r.home.venue?.over25, 0);
  assert.equal(r.meetings.length, 2);
  assert.equal(r.records[0].points, 4);
  assert.equal(r.model, null);
  assert.equal(research(history, g, now + 3600000), null);
  assert.equal(research(history, { ...g, status: "IN_PROGRESS" }, now), null);
  assert.throws(() =>
    results([[now, "A", "B", null, 1, null, null, null, null, false]]),
  );
});

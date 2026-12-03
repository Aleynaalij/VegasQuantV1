import test from "node:test";
import assert from "node:assert/strict";
import { controlWindow, runBacktest, treatedWindow, type BtPlayer } from "../src/lib/contract-backtest";

// Synthetic seasons: every player's output fades late in the year (a shared confounder), and some
// players carry an incentive. `effect` is added to a treated player's games while he is near it.
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function league(effect: number, seed: number, publishedAt = "2026-01-01"): BtPlayer[] {
  const r = rng(seed);
  const players: BtPlayer[] = [];
  for (let i = 0; i < 160; i++) {
    const treated = i < 60;
    const talent = 50 + r() * 40;
    const threshold = Math.round(talent * 14);
    let total = 0;
    const games = [];
    for (let w = 1; w <= 17; w++) {
      const fade = w > 12 ? 0.85 : 1; // late-season fade hits everyone
      const near = treated && threshold - total > 0 && threshold - total <= 2 * (total / Math.max(1, w - 1)) && w > 5;
      const value = Math.max(0, talent * fade * (0.6 + 0.8 * r()) + (near ? effect : 0));
      games.push({ week: w, date: new Date(Date.UTC(2026, 8, 10 + 7 * (w - 1))).toISOString().slice(0, 10), value });
      total += value;
    }
    // Thresholds are set against what was expected of him; the backtest is told the same expectation.
    players.push({ id: `p${i}`, season: 2026, games, expectedPerGame: talent, incentive: treated ? { threshold, sourcePublishedAt: publishedAt } : null });
  }
  return players;
}

test("no true effect: the interval covers zero, though the naive estimate looks negative", () => {
  const res = runBacktest(league(0, 1));
  assert.ok(res.treatedPlayers >= 20, `treated ${res.treatedPlayers}`);
  assert.equal(res.verdict, "no_measurable_difference");
  assert.ok(res.ci95![0] <= 0 && res.ci95![1] >= 0);
  // The late-season fade would fool a before/after comparison with no controls.
  assert.ok(res.naiveTreatedChange! < 0);
});

test("an injected effect is detected with the right sign and size", () => {
  const res = runBacktest(league(15, 2));
  assert.equal(res.verdict, "higher_near_threshold");
  assert.ok(res.effect! > 8 && res.effect! < 22, `effect ${res.effect}`);
});

test("look-ahead: an incentive published after the window is excluded", () => {
  const res = runBacktest(league(15, 3, "2027-06-01"));
  assert.equal(res.treatedPlayers, 0);
  assert.equal(res.verdict, "insufficient_sample");
  assert.ok(res.excludedForLookAhead >= 20);
});

test("the window starts only once he is near, judged before each game", () => {
  const games = [100, 100, 100, 100, 100, 100, 100].map((value, i) => ({ week: i + 1, date: `2026-10-0${i + 1}`, value }));
  const w = treatedWindow({ id: "x", season: 2026, games, incentive: { threshold: 650, sourcePublishedAt: "2026-01-01" } });
  // After 4 games (400) he needs 250 = 2.5 games: not near. After 5 (500) needs 150 ≤ 200: near from game 6.
  assert.equal(w!.startWeek, 6);
  assert.equal(w!.window.length, 2);
  assert.equal(w!.baseline, 100);
});

test("shared controls' noise is in the interval (Codex #339 example)", () => {
  const g = (vals: number[]) => vals.map((value, i) => ({ week: i + 1, date: `2026-10-0${i + 1}`, value }));
  const treated = Array.from({ length: 5 }, (_, i) => ({
    id: `t${i}`, season: 2026, games: g([100, 100, 100, 100, 100, 100, 100]),
    incentive: { threshold: 650, sourcePublishedAt: "2026-01-01" },
  }));
  const controls = [
    { id: "c1", season: 2026, games: g([100, 100, 100, 100, 100, 0, 0]), incentive: null },
    { id: "c2", season: 2026, games: g([100, 100, 100, 100, 100, 300, 300]), incentive: null },
  ];
  const res = runBacktest([...treated, ...controls]);
  assert.equal(res.effect, -50);
  assert.equal(res.verdict, "no_measurable_difference");
  assert.ok(res.ci95![0] < 0 && res.ci95![1] > 0);
});

test("controls are compared over the treated weeks only, missed games not filled from later (Codex #339)", () => {
  const g = (vals: (number | null)[]) =>
    vals.flatMap((value, i) => (value == null ? [] : [{ week: i + 1, date: `2026-10-0${i + 1}`, value }]));
  const treated = Array.from({ length: 5 }, (_, i) => ({
    id: `t${i}`, season: 2026, games: g([100, 100, 100, 100, 100, 100, 100, 0]),
    incentive: { threshold: 650, sourcePublishedAt: "2026-01-01" },
  }));
  const controls = ["c1", "c2"].map((id) => ({ id, season: 2026, games: g([100, 100, 100, 100, 100, 100, null, 0]), incentive: null }));
  const res = runBacktest([...treated, ...controls]);
  assert.equal(res.effect, 0);
  // Two controls, each seen once in weeks 6–7: two control games, not 5 × 2 × 2.
  assert.equal(res.controlGames, 2);
  assert.equal(res.verdict, "no_measurable_difference");
});

test("identical production in both groups shows no effect: windows don't stop on the outcome (Codex #339)", () => {
  // Every combination of eight 0/200 games after five 100-game baselines, once treated and once control.
  const cohort = (treated: boolean) =>
    Array.from({ length: 256 }, (_, m) => {
      const vals = [100, 100, 100, 100, 100, ...Array.from({ length: 8 }, (_, b) => ((m >> b) & 1 ? 200 : 0))];
      return {
        id: `${treated ? "t" : "c"}${m}`,
        season: 2026,
        games: vals.map((value, i) => ({ week: i + 1, date: `2026-10-${String(i + 1).padStart(2, "0")}`, value })),
        incentive: treated ? { threshold: 650, sourcePublishedAt: "2026-01-01" } : null,
      };
    });
  const res = runBacktest([...cohort(true), ...cohort(false)], { draws: 400 });
  assert.equal(res.effect, 0);
  assert.equal(res.verdict, "no_measurable_difference");
  // A longer horizon is still the same for both groups.
  const long = runBacktest([...cohort(true), ...cohort(false)], { draws: 400, horizonWeeks: 4 });
  assert.equal(long.effect, 0);
  assert.equal(long.verdict, "no_measurable_difference");
});

test("controls pass the same entry rule, so regression to the mean is not an effect (Codex #339)", () => {
  // A 1250 threshold is only reached "near" after strong games; unselected controls would regress less.
  const cohort = (treated: boolean) =>
    Array.from({ length: 256 }, (_, m) => {
      const vals = [100, 100, 100, 100, 100, ...Array.from({ length: 8 }, (_, b) => ((m >> b) & 1 ? 200 : 0))];
      return {
        id: `${treated ? "t" : "c"}${m}`,
        season: 2026,
        games: vals.map((value, i) => ({ week: i + 1, date: `2026-10-${String(i + 1).padStart(2, "0")}`, value })),
        incentive: treated ? { threshold: 1250, sourcePublishedAt: "2026-01-01" } : null,
      };
    });
  const res = runBacktest([...cohort(true), ...cohort(false)], { draws: 400 });
  assert.ok(res.treatedPlayers >= 5, `treated ${res.treatedPlayers}`);
  assert.equal(res.effect, 0);
  assert.equal(res.verdict, "no_measurable_difference");
});

test("a control counts only if his pseudo-threshold would have put him near that same week", () => {
  const g = (vals: number[]) => vals.map((value, i) => ({ week: i + 1, date: `2026-10-0${i + 1}`, value }));
  // Treated threshold 6.5 × his early form; a control with early form 100 gets 650.
  const t = { startWeek: 6, endWeek: 7, thresholdRatio: 6.5 };
  const ctl = (vals: number[]) => controlWindow({ id: "c", season: 2026, games: g(vals), incentive: null }, t);
  assert.deepEqual(ctl([100, 100, 100, 100, 100, 100, 100]), { baseline: 100, window: [100, 100] });
  // A weak week 5 leaves 650 out of reach on week 6; a big one has already passed it.
  assert.equal(ctl([100, 100, 100, 100, 0, 100, 100]), null);
  assert.equal(ctl([100, 100, 100, 100, 300, 100, 100]), null);
});

test("one player across five seasons is one player, not five (Codex #339)", () => {
  const g = (vals: number[]) => vals.map((value, i) => ({ week: i + 1, date: `2026-10-0${i + 1}`, value }));
  const rows = [2022, 2023, 2024, 2025, 2026].flatMap((season) => [
    { id: "t", season, games: g([100, 100, 100, 100, 100, 150, 150]), incentive: { threshold: 650, sourcePublishedAt: "2000-01-01" } },
    { id: "c", season, games: g([100, 100, 100, 100, 100, 100, 100]), incentive: null },
  ]);
  const res = runBacktest(rows);
  assert.equal(res.treatedPlayers, 1);
  assert.equal(res.controlPlayers, 1);
  assert.equal(res.verdict, "insufficient_sample");
});

test("a shared proportional decline cancels across production levels (Codex #339)", () => {
  const g = (vals: number[]) => vals.map((value, i) => ({ week: i + 1, date: `2026-10-0${i + 1}`, value }));
  const treated = Array.from({ length: 5 }, (_, i) => ({
    id: `t${i}`, season: 2026, games: g([100, 100, 100, 100, 100, 80, 80]),
    incentive: { threshold: 650, sourcePublishedAt: "2026-01-01" },
  }));
  const controls = ["c1", "c2"].map((id) => ({ id, season: 2026, games: g([50, 50, 50, 50, 50, 40, 40]), incentive: null }));
  const res = runBacktest([...treated, ...controls]);
  assert.equal(res.effect, 0);
  assert.equal(res.verdict, "no_measurable_difference");
});

test("controls use the treated publication cutoff, so a late-published incentive keeps its controls (Codex #339)", () => {
  const g = (vals: number[]) => vals.map((value, i) => ({ week: i + 1, date: `2026-10-0${i + 1}`, value }));
  // Near from week 6, but the source appeared between games 6 and 7: the window starts at week 7.
  const treated = Array.from({ length: 5 }, (_, i) => ({
    id: `t${i}`, season: 2026, games: g([100, 100, 100, 100, 100, 100, 100]),
    incentive: { threshold: 650, sourcePublishedAt: "2026-10-06T12:00:00Z" },
  }));
  const controls = ["c1", "c2"].map((id) => ({ id, season: 2026, games: g([100, 100, 100, 100, 100, 100, 100]), incentive: null }));
  const res = runBacktest([...treated, ...controls]);
  assert.equal(res.treatedPlayers, 5);
  assert.equal(res.controlPlayers, 2);
  assert.equal(res.effect, 0);
  assert.equal(res.verdict, "no_measurable_difference");
});

test("small samples say so instead of guessing", () => {
  const res = runBacktest(league(0, 4).filter((p, i) => !p.incentive || i < 3));
  assert.equal(res.verdict, "insufficient_sample");
  assert.equal(res.effect, null);
});

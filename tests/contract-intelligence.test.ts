import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeIncentive,
  buildRadar,
  classify,
  currentValue,
  RADAR_RULES,
  type Incentive,
  type Progress,
} from "../src/lib/contract-intelligence";
import { SYNTHETIC_AS_OF, SYNTHETIC_ROWS } from "../src/lib/contract-synthetic";

const NOW = new Date(SYNTHETIC_AS_OF);
const row = (id: string) => SYNTHETIC_ROWS.find((r) => r.incentive.id === id)!;
const base: Incentive = { ...row("syn-wr-a").incentive };
const games = (vals: number[]) => vals.map((value, i) => ({ date: `2026-10-${String(i + 1).padStart(2, "0")}`, value }));

test("the directive's example: 957 of 1,000 with two games left", () => {
  const { incentive, progress, propLine } = row("syn-wr-a");
  const a = analyzeIncentive(incentive, progress, { propLine });
  assert.equal(a.facts.current, 957);
  assert.equal(a.facts.payoutUsd, 750000);
  assert.equal(a.calculations.percentComplete, 95.7);
  assert.equal(a.calculations.remaining, 43);
  assert.equal(a.calculations.requiredPerGame, 21.5);
  assert.equal(a.calculations.attainability, "within_season_average");
  assert.match(a.context.propLineNote!, /43 he needs is above the 39.5 line/);
  assert.doesNotMatch(JSON.stringify(a), /edge|lock|will (reach|chase|hit)/i);
});

test("the second card: 932 of 1,000 with three games left", () => {
  const a = analyzeIncentive(row("syn-wr-b").incentive, row("syn-wr-b").progress);
  assert.equal(a.calculations.percentComplete, 93.2);
  assert.equal(a.calculations.remaining, 68);
  assert.equal(a.calculations.requiredPerGame, 22.7);
});

test("undisclosed thresholds and payouts stay unknown, never estimated", () => {
  const a = analyzeIncentive({ ...base, threshold: null, payoutUsd: null }, row("syn-wr-a").progress);
  assert.equal(a.facts.threshold, null);
  assert.equal(a.facts.payoutUsd, null);
  assert.equal(a.calculations.percentComplete, null);
  assert.equal(a.calculations.requiredPerGame, null);
  assert.equal(a.calculations.attainability, "undisclosed");
});

test("attainability: achieved, beyond season best, out of games", () => {
  const p: Progress = { asOf: SYNTHETIC_AS_OF, games: games([100, 100, 100]), gamesRemaining: 1 };
  assert.equal(analyzeIncentive({ ...base, threshold: 250 }, p).calculations.attainability, "achieved");
  assert.equal(analyzeIncentive({ ...base, threshold: 450 }, p).calculations.attainability, "beyond_season_best");
  assert.equal(analyzeIncentive({ ...base, threshold: 380 }, p).calculations.attainability, "within_season_average");
  assert.equal(analyzeIncentive({ ...base, threshold: 390 }, p).calculations.attainability, "within_season_average");
  assert.equal(analyzeIncentive({ ...base, threshold: 301 }, { ...p, gamesRemaining: 0 }).calculations.attainability, "no_longer_attainable");
});

test("fractional totals stay fractional: 4.5 sacks is not 5 (Codex #339)", () => {
  const inc = { ...base, category: "sacks", threshold: 5 };
  const a = analyzeIncentive(inc, { asOf: SYNTHETIC_AS_OF, games: games([1, 0.5, 2, 1]), gamesRemaining: 3 });
  assert.equal(a.facts.current, 4.5);
  assert.equal(a.calculations.remaining, 0.5);
  assert.notEqual(a.calculations.attainability, "achieved");
});

test("per-game average: the average needed over the remaining games", () => {
  const inc = { ...base, category: "points_per_game", measure: "per_game" as const, threshold: 25 };
  // 20 a game over 10 games; 10 left: needs 30 a game to finish at 25.
  const a = analyzeIncentive(inc, { asOf: SYNTHETIC_AS_OF, games: games(Array(10).fill(20)), gamesRemaining: 10 });
  assert.equal(a.facts.current, 20);
  assert.equal(a.calculations.requiredPerGame, 30);
  assert.equal(a.calculations.attainability, "beyond_season_best");
});

test("percentage: needed rate on the remaining volume, capped at 100%", () => {
  const inc = { ...base, category: "three_pct", measure: "percentage" as const, threshold: 40 };
  const g = Array.from({ length: 10 }, (_, i) => ({ date: `2026-11-${i + 1}`, value: 0, made: 3, attempts: 8 }));
  assert.equal(currentValue("percentage", g), 37.5);
  const a = analyzeIncentive(inc, { asOf: SYNTHETIC_AS_OF, games: g, gamesRemaining: 10 });
  assert.equal(a.calculations.requiredPerGame, 42.5);
  assert.equal(a.calculations.attainability, "above_season_average");
  const late = analyzeIncentive({ ...inc, threshold: 60 }, { asOf: SYNTHETIC_AS_OF, games: g, gamesRemaining: 1 });
  assert.equal(late.calculations.attainability, "no_longer_attainable");
});

test("the projection is labelled, reproducible and respects availability", () => {
  const { incentive, progress } = row("syn-wr-b");
  const a1 = analyzeIncentive(incentive, progress);
  const a2 = analyzeIncentive(incentive, progress);
  assert.equal(a1.projections.resampledShare, a2.projections.resampledShare);
  assert.ok(a1.projections.resampledShare! > 0.9);
  assert.match(a1.projections.method, /Not a forecast of intent/);
  // Receiver A needs 43 in two games; ruled out of the next one, only one game counts.
  const ra = row("syn-wr-a");
  const healthy = analyzeIncentive(ra.incentive, ra.progress);
  const out = analyzeIncentive(ra.incentive, { ...ra.progress, availability: "out" });
  assert.ok(out.projections.projectedFinish! < healthy.projections.projectedFinish!);
  assert.ok(out.projections.resampledShare! < healthy.projections.resampledShare!);
});

test("radar classes follow the written rules", () => {
  const radar = buildRadar(SYNTHETIC_ROWS, NOW);
  const cls = Object.fromEntries(radar.map((e) => [e.incentive.id, e]));
  assert.equal(cls["syn-wr-a"].cls, "within_single_game_range");
  assert.ok(cls["syn-wr-a"].flags.includes("milestone_approaching"));
  assert.equal(cls["syn-wr-b"].cls, "within_single_game_range");
  assert.equal(cls["syn-edge"].cls, "multiple_games_required");
  assert.ok(cls["syn-edge"].flags.includes("team_dependent"));
  assert.equal(cls["syn-qb"].cls, "verification_pending");
  assert.ok(cls["syn-qb"].flags.includes("stale_verification"));
  for (const e of radar) assert.ok(RADAR_RULES[e.cls]);
  // Single-game range entries come first.
  assert.equal(radar[0].cls, "within_single_game_range");
});

test("members never see unverified incentives; voided ones drop out for everyone", () => {
  const rows = [...SYNTHETIC_ROWS, { ...row("syn-rb"), incentive: { ...row("syn-rb").incentive, id: "void", status: "voided" as const } }];
  assert.ok(!buildRadar(rows, NOW, "member").some((e) => e.incentive.verification === "single_source"));
  assert.ok(!buildRadar(rows, NOW, "admin").some((e) => e.incentive.id === "void"));
});

test("contradicted incentives are pending, whatever the progress", () => {
  const { incentive, progress } = row("syn-wr-a");
  const a = analyzeIncentive({ ...incentive, verification: "contradicted" }, progress);
  assert.equal(classify({ ...incentive, verification: "contradicted" }, a, NOW).cls, "verification_pending");
});

test("multiple incentives for one player are flagged", () => {
  const extra = { ...row("syn-wr-a"), incentive: { ...row("syn-wr-a").incentive, id: "syn-wr-a-td", category: "receptions", threshold: 90 } };
  const radar = buildRadar([...SYNTHETIC_ROWS, extra], NOW);
  assert.ok(radar.filter((e) => e.incentive.player === "Synthetic Receiver A").every((e) => e.flags.includes("multiple_incentives_active")));
});

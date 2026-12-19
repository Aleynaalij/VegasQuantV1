import assert from "node:assert/strict";
import test from "node:test";
import { defenseHistory, pointsDefenseContext, type DefenseHistory } from "../src/lib/nba-points-defense";
import { propEstimate, seasonLines, type GameStat } from "../src/lib/nba-research-tab";

const tip = (d: number) => `2026-12-${String(d).padStart(2, "0")}T23:00:00Z`;
const key = (d: number) => tip(d).slice(0, 10);
const tiers = new Map<string, "Strong" | "Weak">([["Tough Team", "Strong"], ["Soft Team", "Weak"]]);
const history: DefenseHistory = new Map(Array.from({ length: 20 }, (_, i) => [key(i + 1), tiers]));
const form: GameStat[] = Array.from({ length: 14 }, (_, i) => ({
  pts: i < 10 ? 20 : 10, reb: 5, ast: 0, min: 30,
  at: tip(14 - i), opponentTeam: i < 10 ? "Soft Team" : "Tough Team",
}));

test("ten Overs versus weak defenses do not imply an Over versus a strong defense", () => {
  const strong = pointsDefenseContext(form, history, "Tough Team", tip(20), 15.5);
  const weak = pointsDefenseContext(form, history, "Soft Team", tip(20), 15.5);
  assert.deepEqual(strong.splits.Strong, { games: 4, average: 10, overs: 0, pushes: 0 });
  assert.deepEqual(strong.splits.Weak, { games: 10, average: 20, overs: 10, pushes: 0 });
  assert.ok(strong.rate != null && weak.rate != null);
  assert.ok(propEstimate(form, "player_points", 15.5, 30, 1.15, strong.rate)!.projection < 15.5);
  assert.ok(propEstimate(form, "player_points", 15.5, 30, 0.85, weak.rate)!.projection > 15.5);
  assert.equal(propEstimate(form, "player_points", 15.5, 30, 1.15, strong.rate)!.projection,
    propEstimate(form, "player_points", 15.5, 30, 0.85, strong.rate)!.projection);
  assert.deepEqual(propEstimate(form, "player_rebounds", 5.5, 30, 1, strong.rate),
    propEstimate(form, "player_rebounds", 5.5, 30, 1));
});

test("no invented tiers or points, no same-day or future sample, and pushes stay distinct", () => {
  const sample = [
    ...form.slice(0, 10),
    { ...form[10], pts: 15, at: tip(19) },
    { ...form[10], pts: 0, pointsRecorded: false },
    { ...form[10], pts: 90, at: tip(20) },
    { ...form[10], pts: 90, at: tip(21) },
  ];
  const c = pointsDefenseContext(sample, history, "Tough Team", tip(20), 15);
  assert.deepEqual(c.splits.Strong, { games: 1, average: 15, overs: 0, pushes: 1 });
  assert.equal(c.rate, null);
  assert.equal(pointsDefenseContext(form, history, "Unranked", tip(20), 15).tonight, null);
  const [p] = seasonLines([{ athlete_id: "1", player: "Sample", team: "Home", played: true,
    minutes: 30, points: null, rebounds: 0, assists: 0, tipoff: tip(19), opponent: "Tough Team", opponent_abbr: "TGH" }]);
  assert.equal(p.games[0].opponentTeam, "Tough Team");
  assert.equal(p.games[0].pointsRecorded, false);
});

test("rankings use only earlier Eastern days, possessions, and a common team pool", () => {
  const games = Array.from({length: 50}, (_, i) => {
    const pair = i % 10;
    return { id: String(i), tipoff: tip(Math.floor(i / 10) + 1), away: `A${pair}`, home: `H${pair}`,
      awayPoints: 90 + pair, homePoints: 110 + pair, possessions: 100 };
  });
  const before = defenseHistory(games, [tip(5), tip(6), tip(7)]);
  assert.equal(before.get(key(5))!.size, 0);
  assert.equal(before.get(key(6))!.get("H0"), "Strong");
  assert.equal(before.get(key(6))!.get("A9"), "Weak");
  const extra = { ...games[0], id: "late", tipoff: tip(6), awayPoints: 300, homePoints: 60 };
  const after = defenseHistory([...games, extra], [tip(6), tip(7)]);
  assert.deepEqual(before.get(key(6)), after.get(key(6)));
  assert.notDeepEqual(before.get(key(7)), after.get(key(7)));
});

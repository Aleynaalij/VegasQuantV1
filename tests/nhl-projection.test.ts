import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import {
  MIN_GP,
  playerKey,
  projectSkaters,
  projectionFor,
  type ProjectionInputs,
} from "../src/lib/nhl-projection";

// Synthetic league: forwards shoot 7.2 per 60 at 10%, defencemen 3.6 per 60 at 5%.
const league = {
  F: { toi: 3600 * 1000, shots: 7200, goals: 720 },
  D: { toi: 3600 * 1000, shots: 3600, goals: 180 },
};
const skater = (over: Partial<ProjectionInputs["skaters"][number]> = {}) => ({
  game_id: "g1",
  athlete_id: "1",
  player: "Sample Sniper",
  team_id: "10",
  position: "F" as const,
  gp: 20,
  toi: 20 * 1200,
  pp_toi: 0,
  shots: 80,
  goals: 12,
  l5_toi: 1200,
  ...over,
});
const inputs = (
  skaters: ProjectionInputs["skaters"],
  teams = {},
): ProjectionInputs => ({
  league,
  teams,
  games: [{ game_id: "g1", away: "10", home: "20" }],
  skaters,
});

test("expected shots follow shots per 60 and ice time, shrunk toward the position", () => {
  const p = projectionFor(
    projectSkaters(inputs([skater()])),
    "g1",
    "Sample Sniper",
  )!;
  // 80 shots in 400 min = 12/60; prior adds 100 min at 7.2/60 → (80+12)/(400/60+100/60)=11.04/60.
  assert.equal(p.toi, 20);
  assert.equal(p.shots, 3.7);
  // Shooting % (12 + 200×10%)/(80+200) = 11.4%; λ = 3.68 × .114 ≈ .42 → 1-e^-.42 ≈ 34%.
  assert.ok(Math.abs(p.goal - 0.343) < 0.005, String(p.goal));
});

test("a defenceman with the same shots projects lower: his prior is the defence rate", () => {
  const map = projectSkaters(
    inputs([skater({ position: "D", player: "Sample Dman", goals: 2 })]),
  );
  const d = projectionFor(map, "g1", "Sample Dman")!;
  assert.ok(d.goal < 0.2, String(d.goal));
});

test("recent ice time leads: a promoted player projects more shots", () => {
  const base = projectSkaters(inputs([skater()]));
  const promoted = projectSkaters(inputs([skater({ l5_toi: 1500 })]));
  assert.ok(
    projectionFor(promoted, "g1", "Sample Sniper")!.shots >
      projectionFor(base, "g1", "Sample Sniper")!.shots,
  );
});

test("a leaky opponent raises the chance to score; a stingy one lowers it", () => {
  const avg = { "10": { gp: 20, ga: 60 }, "20": { gp: 20, ga: 60 } };
  const leaky = { "10": { gp: 20, ga: 40 }, "20": { gp: 20, ga: 80 } };
  const goal = (teams: object) =>
    projectionFor(
      projectSkaters(inputs([skater()], teams)),
      "g1",
      "Sample Sniper",
    )!.goal;
  assert.ok(goal(leaky) > goal(avg));
  assert.ok(
    Math.abs(goal(avg) - goal({})) < 1e-9,
    "average defence changes nothing",
  );
});

test("too few games, no league rate or no inputs: no projection", () => {
  assert.equal(projectSkaters(inputs([skater({ gp: MIN_GP - 1 })])).size, 0);
  assert.equal(projectSkaters({ ...inputs([skater()]), league: {} }).size, 0);
  assert.equal(projectSkaters(null).size, 0);
});

test("board names match ESPN names across accents and punctuation", () => {
  const map = projectSkaters(inputs([skater({ player: "Tim Stützle" })]));
  assert.ok(projectionFor(map, "g1", "Tim Stutzle"));
  assert.equal(playerKey("J.T. Miller"), playerKey("JT Miller"));
  assert.equal(
    projectionFor(map, "g2", "Tim Stutzle"),
    null,
    "same name, other game: none",
  );
});

test("same-game namesakes get no projection, whatever the row order", () => {
  const a = skater({ athlete_id: "1", player: "Sebastian Aho", team_id: "10" });
  const b = skater({
    athlete_id: "2",
    player: "Sebastian Aho",
    team_id: "20",
    position: "D",
    shots: 20,
    goals: 1,
  });
  for (const rows of [
    [a, b],
    [b, a],
  ]) {
    const map = projectSkaters(inputs(rows));
    assert.equal(projectionFor(map, "g1", "Sebastian Aho"), null);
  }
  // A namesake below the games minimum still makes the quote ambiguous.
  const rookie = skater({
    athlete_id: "3",
    player: "Sebastian Aho",
    team_id: "20",
    gp: 1,
  });
  assert.equal(
    projectionFor(projectSkaters(inputs([a, rookie])), "g1", "Sebastian Aho"),
    null,
  );
  // Different games are fine.
  const other = { ...b, game_id: "g2" };
  const map = projectSkaters({
    ...inputs([a, other]),
    games: [...inputs([]).games, { game_id: "g2", away: "20", home: "30" }],
  });
  assert.ok(projectionFor(map, "g1", "Sebastian Aho"));
  assert.ok(projectionFor(map, "g2", "Sebastian Aho"));
});

test("the card labels the projection and never calls it an edge", () => {
  const rail = readFileSync("src/components/sport/nhl-player-rail.tsx", "utf8");
  assert.match(rail, /VQ projection/);
  assert.match(rail, /not an\s+edge/);
  assert.doesNotMatch(rail, /\bedge:/i);
});

test("skater box scores and projection inputs (pglite)", () => {
  execFileSync(process.execPath, ["tests/sql/nhl-skater-games.mjs"], {
    stdio: "pipe",
  });
});

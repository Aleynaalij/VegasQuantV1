import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { periodPayload } from "../supabase/functions/nba-results/parse";

// Synthetic game: two players a side, one bench player who did not play. Not real stats.
const game = {
  provider_id: "900",
  away_team: "Boston Celtics",
  home_team: "New York Knicks",
};
const athlete = (id: string, played = true) => ({
  athlete: { id, displayName: `P${id}` },
  stats: played ? ["1"] : [],
  didNotPlay: !played,
});
type P = {
  period: number;
  type: string;
  text?: string;
  who: string[];
  score?: number;
  shot?: boolean;
};
const summary = (
  plays: P[],
  status = { name: "STATUS_FINAL", completed: true },
) => ({
  header: { id: "900", competitions: [{ status: { type: status } }] },
  boxscore: {
    players: [
      {
        team: { displayName: "Boston Celtics" },
        statistics: [{ athletes: [athlete("1"), athlete("2")] }],
      },
      {
        team: { displayName: "New York Knicks" },
        statistics: [{ athletes: [athlete("3"), athlete("4", false)] }],
      },
    ],
  },
  plays: plays.map((p) => ({
    period: { number: p.period },
    type: { text: p.type },
    text: p.text ?? "",
    scoringPlay: p.score != null,
    shootingPlay: p.shot ?? p.score != null,
    scoreValue: p.score ?? 0,
    participants: p.who.map((id) => ({ athlete: { id } })),
  })),
});
const plays: P[] = [
  {
    period: 1,
    type: "Jump Shot",
    text: "P1 makes 18-foot jumper (P2 assists)",
    who: ["1", "2"],
    score: 2,
  },
  { period: 1, type: "Defensive Rebound", who: ["3"] },
  {
    period: 1,
    type: "Free Throw - 1 of 2",
    text: "P1 makes free throw 1 of 2",
    who: ["1"],
    score: 1,
  },
  // A free throw never carries an assist, even when its text names a second player.
  {
    period: 2,
    type: "Free Throw - 2 of 2",
    text: "P3 makes free throw 2 of 2 assists",
    who: ["3", "1"],
    score: 1,
  },
  { period: 2, type: "Offensive Team Rebound", who: [] },
  {
    period: 3,
    type: "Three Point Jumper",
    text: "P3 makes 26-foot three (P1 assists)",
    who: ["3", "1"],
    score: 3,
  },
  {
    period: 3,
    type: "Jump Shot",
    text: "P2 misses 15-foot jumper",
    who: ["2"],
    shot: true,
  },
  { period: 3, type: "Offensive Rebound", who: ["2"] },
  {
    period: 4,
    type: "Layup Shot",
    // ESPN sometimes lists the passer without writing "assists": the box score counts it.
    text: "P2 makes layup",
    who: ["2", "1"],
    score: 2,
  },
  {
    period: 5,
    type: "Dunk",
    text: "P3 makes dunk (P3 assists)",
    who: ["3"],
    score: 2,
  },
];

test("periods: points, rebounds and assists by quarter, overtime included", () => {
  const p = periodPayload(summary(plays) as never, game);
  assert.ok(typeof p !== "string" && p.completed);
  assert.equal(p.periods, 5);
  const by = Object.fromEntries(
    p.players.map((x) => [x.athlete_id, x.periods]),
  );
  assert.deepEqual(
    by["1"].map((x) => [x.points, x.rebounds, x.assists]),
    [
      [3, 0, 0],
      [0, 0, 0],
      [0, 0, 1],
      [0, 0, 1],
      [0, 0, 0],
    ],
  );
  assert.deepEqual(
    by["2"].map((x) => [x.points, x.rebounds, x.assists]),
    [
      [0, 0, 1],
      [0, 0, 0],
      [0, 1, 0],
      [2, 0, 0],
      [0, 0, 0],
    ],
  );
  // The free throw's second participant gets nothing; a play without a second participant credits no assist.
  assert.deepEqual(
    by["3"].map((x) => [x.points, x.rebounds, x.assists]),
    [
      [0, 1, 0],
      [1, 0, 0],
      [3, 0, 0],
      [0, 0, 0],
      [2, 0, 0],
    ],
  );
  assert.deepEqual(by["4"], []); // did not play
  assert.deepEqual(
    by["1"].map((x) => x.period),
    [1, 2, 3, 4, 5],
  );
});

test("periods: a regulation game always has four, even with a quiet fourth", () => {
  const p = periodPayload(
    summary(plays.filter((x) => x.period <= 3)) as never,
    game,
  );
  assert.ok(typeof p !== "string" && p.completed && p.periods === 4);
  assert.ok(
    p.players.every((x) => x.periods.length === 0 || x.periods.length === 4),
  );
});

test("periods: unfinished, mismatched or empty summaries are not recorded", () => {
  assert.deepEqual(
    periodPayload(
      summary(plays, { name: "STATUS_IN_PROGRESS", completed: false }) as never,
      game,
    ),
    {
      provider_id: "900",
      completed: false,
    },
  );
  assert.match(
    String(
      periodPayload(summary(plays) as never, { ...game, provider_id: "901" }),
    ),
    /mismatch/,
  );
  assert.match(
    String(periodPayload(summary([]) as never, game)),
    /no play-by-play/,
  );
  assert.match(
    String(
      periodPayload(
        summary([{ period: 0, type: "Jump Shot", who: [] }]) as never,
        game,
      ),
    ),
    /unreadable period/,
  );
});

test("period tables: adds up to the box score or is refused, immutable, retried after 12 hours", () => {
  execFileSync(process.execPath, ["tests/sql/nba-player-periods.mjs"], {
    stdio: "pipe",
  });
});

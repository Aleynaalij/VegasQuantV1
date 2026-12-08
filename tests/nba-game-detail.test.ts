import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import {
  clockSeconds,
  detailPayload,
} from "../supabase/functions/nba-results/parse";

// Synthetic game, not real stats: five starters a side (a1-a5, h1-h5) and one bench player each.
const game = { provider_id: "900", away_team: "Away", home_team: "Home" };
const roster = (side: string) =>
  [1, 2, 3, 4, 5, 6].map((n) => ({
    athlete: { id: `${side}${n}` },
    stats: ["1"],
    starter: n <= 5,
  }));
type P = {
  period: number;
  clock: string;
  type: string;
  text?: string;
  who: string[];
  score?: number;
  shot?: 2 | 3;
  xy?: [number, number];
};
let seq = 0;
const summary = (plays: P[]) => ({
  header: {
    id: "900",
    competitions: [
      { status: { type: { name: "STATUS_FINAL", completed: true } } },
    ],
  },
  boxscore: {
    teams: ["Away", "Home"].map((t, i) => ({
      team: { displayName: t },
      statistics: [
        {
          name: "fieldGoalsMade-fieldGoalsAttempted",
          displayValue: i ? "1-1" : "2-3",
        },
        { name: "freeThrowsMade-freeThrowsAttempted", displayValue: "0-0" },
        { name: "offensiveRebounds", displayValue: "1" },
        { name: "totalTurnovers", displayValue: i ? "4" : "3" },
      ],
    })),
    players: [
      {
        team: { displayName: "Away" },
        statistics: [{ athletes: roster("a") }],
      },
      {
        team: { displayName: "Home" },
        statistics: [{ athletes: roster("h") }],
      },
    ],
  },
  plays: plays.map((p) => ({
    sequenceNumber: String(++seq),
    period: { number: p.period },
    clock: { displayValue: p.clock },
    type: { text: p.type },
    text: p.text ?? "",
    scoringPlay: p.score != null,
    shootingPlay: p.shot != null,
    scoreValue: p.score ?? 0,
    pointsAttempted: p.shot ?? 0,
    coordinate: p.xy
      ? { x: p.xy[0], y: p.xy[1] }
      : { x: -214748340, y: -214748365 },
    participants: p.who.map((id) => ({ athlete: { id } })),
  })),
});
// A quiet quarter: each side's five on court touch the ball once, so its opening five can be read.
const quarter = (n: number): P[] => [
  { period: n, clock: "12:00", type: "Jumpball", who: [] },
  {
    period: n,
    clock: "6:00",
    type: "Lost Ball Turnover",
    who: ["a1", "a2", "a3", "a4", "a5"],
  },
  {
    period: n,
    clock: "5:00",
    type: "Lost Ball Turnover",
    who: ["h1", "h2", "h3", "h4", "h5"],
  },
  { period: n, clock: "0:00", type: "End Period", who: [] },
];
const plays: P[] = [
  ...quarter(1).slice(0, 1),
  {
    period: 1,
    clock: "11:00",
    type: "Jump Shot",
    who: ["a1"],
    score: 3,
    shot: 3,
    xy: [3, 20],
  },
  {
    period: 1,
    clock: "10:00",
    type: "Layup Shot",
    who: ["h1"],
    score: 2,
    shot: 2,
    xy: [25, 3],
  },
  {
    period: 1,
    clock: "6:00",
    type: "Substitution",
    text: "a6 enters the game for a5",
    who: ["a6", "a5"],
  },
  { period: 1, clock: "5:00", type: "Jump Shot", who: ["a6"], shot: 2 },
  {
    period: 1,
    clock: "0:01",
    type: "Jump Shot",
    text: "a2 misses heave jump shot",
    who: ["a2"],
    shot: 3,
  },
  ...quarter(1).slice(3),
  // Quarter 2 opens with a5 back for a6, unlogged: a5 acts before any sub, a6 never appears.
  { period: 2, clock: "12:00", type: "Jumpball", who: [] },
  { period: 2, clock: "11:30", type: "Defensive Rebound", who: ["a5"] },
  {
    period: 2,
    clock: "11:00",
    type: "Lost Ball Turnover",
    who: ["a1", "a2", "a3", "a4"],
  },
  {
    period: 2,
    clock: "10:59",
    type: "Steal",
    who: ["h1", "h2", "h3", "h4", "h5"],
  },
  {
    period: 2,
    clock: "9:00",
    type: "Dunk Shot",
    who: ["a4"],
    score: 2,
    shot: 2,
    xy: [25, 1],
  },
  ...quarter(2).slice(3),
  ...quarter(3),
  ...quarter(4),
];

test("detail: shots with spots, a missed heave left out, and team box for possessions", () => {
  const p = detailPayload(summary(plays) as never, game);
  assert.ok(typeof p !== "string" && p.completed);
  assert.equal(p.periods, 4);
  assert.deepEqual(
    p.shots?.map((s) => [s.athlete_id, s.made, s.three, s.x, s.y]),
    [
      ["a1", true, true, 3, 20],
      ["h1", true, false, 25, 3],
      ["a6", false, false, null, null],
      ["a4", true, false, 25, 1],
    ],
  );
  assert.deepEqual(p.teams, [
    { side: "away", fga: 3, fta: 0, oreb: 1, tov: 3 },
    { side: "home", fga: 1, fta: 0, oreb: 1, tov: 4 },
  ]);
});

test("detail: on/off seconds and points from starters, subs and inferred quarter openers", () => {
  const p = detailPayload(summary(plays) as never, game);
  assert.ok(typeof p !== "string" && p.completed && p.onoff);
  const by = Object.fromEntries(p.onoff.map((o) => [o.athlete_id, o]));
  assert.deepEqual(by.a1, {
    athlete_id: "a1",
    seconds: 2880,
    team_pts: 5,
    opp_pts: 2,
  });
  // a5 sat the last 6 minutes of the 1st; a6 played them and scored nothing.
  assert.deepEqual(by.a5, {
    athlete_id: "a5",
    seconds: 2880 - 360,
    team_pts: 5,
    opp_pts: 2,
  });
  assert.deepEqual(by.a6, {
    athlete_id: "a6",
    seconds: 360,
    team_pts: 0,
    opp_pts: 0,
  });
  assert.deepEqual(by.h6, {
    athlete_id: "h6",
    seconds: 0,
    team_pts: 0,
    opp_pts: 0,
  });
  // Five a side, the whole game: seconds add up to 5 x 48 minutes for each side.
  const side = (s: string) =>
    p
      .onoff!.filter((o) => o.athlete_id.startsWith(s))
      .reduce((a, o) => a + o.seconds, 0);
  assert.equal(side("a"), 5 * 2880);
  assert.equal(side("h"), 5 * 2880);
});

test("detail: on/off is null when a quarter cannot be opened with five a side", () => {
  // Nobody on the away side acts in the 3rd, so its opening five is unknown.
  const p = detailPayload(
    summary([
      ...plays.filter((x) => x.period < 3),
      { period: 3, clock: "12:00", type: "Jumpball", who: [] },
      {
        period: 3,
        clock: "5:00",
        type: "Jump Shot",
        who: ["a1", "a2"],
        shot: 2,
      },
      { period: 3, clock: "0:00", type: "End Period", who: [] },
      ...quarter(4),
    ]) as never,
    game,
  );
  assert.ok(typeof p !== "string" && p.completed);
  assert.equal(p.onoff, null);
  assert.equal(p.shots?.length, 5); // shots still read
});

test("detail: unfinished or mismatched summaries are not recorded; clocks read", () => {
  const s = summary(plays);
  s.header.competitions[0].status.type = {
    name: "STATUS_IN_PROGRESS",
    completed: false,
  };
  assert.deepEqual(detailPayload(s as never, game), {
    provider_id: "900",
    completed: false,
  });
  assert.match(
    String(
      detailPayload(summary(plays) as never, { ...game, provider_id: "1" }),
    ),
    /mismatch/,
  );
  assert.equal(clockSeconds("10:48"), 648);
  assert.equal(clockSeconds("45.3"), 45);
  assert.equal(clockSeconds("0:07"), 7);
  assert.ok(Number.isNaN(clockSeconds("soon")));
});

test("detail tables: each part adds up to the box score or is refused, immutable, retried after 12 hours", () => {
  execFileSync(process.execPath, ["tests/sql/nba-shots-onoff-pace.mjs"], {
    stdio: "pipe",
  });
});

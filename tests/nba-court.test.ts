import assert from "node:assert/strict";
import test from "node:test";
import {
  lineHistory,
  onOffSplit,
  possessions,
  teamPace,
  zoneOf,
  zoneSplits,
} from "../src/lib/nba-court";

// Synthetic rows only.
const s = (
  x: number | null,
  y: number | null,
  made: boolean,
  three = false,
) => ({
  game_id: "g1",
  x,
  y,
  made,
  three,
});

test("zones: rim, paint, mid-range, corner and above-the-break threes; uncharted shots left out", () => {
  assert.equal(zoneOf(s(25, 2, true)), "rim");
  assert.equal(zoneOf(s(20, 8, true)), "paint");
  assert.equal(zoneOf(s(10, 15, false)), "mid");
  assert.equal(zoneOf(s(1, 3, true, true)), "corner3");
  assert.equal(zoneOf(s(25, 26, false, true)), "arc3");
  assert.equal(zoneOf(s(null, null, true)), null);
  const z = zoneSplits([
    s(25, 2, true),
    s(25, 1, false),
    s(1, 3, true, true),
    s(null, null, true),
  ]);
  assert.deepEqual(
    z.map((l) => [l.key, l.made, l.att, l.pct, l.share]),
    [
      ["rim", 1, 2, 50, 67],
      ["paint", 0, 0, null, 0],
      ["mid", 0, 0, null, 0],
      ["corner3", 1, 1, 100, 33],
      ["arc3", 0, 0, null, 0],
    ],
  );
});

test("on/off: team margin per 48 with him on and off, off-court is the game minus his stints", () => {
  const finals = new Map([
    ["g1", { team: 110, opp: 100, periods: 4 }],
    ["g2", { team: 100, opp: 104, periods: 5 }],
  ]);
  // g1: 36 minutes on at +12, so 12 off at -2. g2 (overtime, 53 minutes): 40 on at +2, 13 off at -6.
  const split = onOffSplit(
    [
      { game_id: "g1", seconds: 2160, team_pts: 80, opp_pts: 68 },
      { game_id: "g2", seconds: 2400, team_pts: 80, opp_pts: 78 },
      { game_id: "g3", seconds: 600, team_pts: 20, opp_pts: 10 }, // no final recorded: left out
    ],
    finals,
  );
  assert.deepEqual(split, {
    games: 2,
    on: { minutes: 76, net: Math.round((14 / 4560) * 2880 * 10) / 10 },
    off: { minutes: 25, net: Math.round((-8 / 1500) * 2880 * 10) / 10 },
  });
  assert.equal(onOffSplit([], finals).on.net, null);
});

test("pace: both sides' possessions per 48, overtime scaled, fastest ranked first", () => {
  const box = (
    game_id: string,
    side: "away" | "home",
    fga: number,
    periods = 4,
  ) => ({
    game_id,
    side,
    periods,
    fga,
    fta: 25,
    oreb: 10,
    tov: 14,
  });
  assert.equal(possessions(box("x", "away", 88)), 88 + 11 - 10 + 14);
  const pace = teamPace(
    [
      box("g1", "away", 90),
      box("g1", "home", 86),
      box("g2", "away", 80, 5),
      box("g2", "home", 84, 5),
      box("g3", "away", 70),
    ],
    new Map([
      ["g1", { away_team: "Fast", home_team: "Mid" }],
      ["g2", { away_team: "Slow", home_team: "Mid" }],
      ["g3", { away_team: "Slow", home_team: "Fast" }], // one side only: left out
    ]),
  );
  const g1 = (90 + 86) / 2 + 11 - 10 + 14;
  const g2 = ((80 + 84) / 2 + 11 - 10 + 14) * (2880 / 3180);
  assert.deepEqual(
    pace.map((t) => [t.team, t.games, t.pace, t.rank]),
    [
      ["Fast", 1, Math.round(g1 * 10) / 10, 1],
      ["Mid", 2, Math.round(((g1 + g2) / 2) * 10) / 10, 2],
      ["Slow", 1, Math.round(g2 * 10) / 10, 3],
    ],
  );
});

test("line history: one book, one market, his line over time, unchanged snapshots dropped", () => {
  const snap = (
    at: string,
    lines: [number, number, number][],
    book = "FanDuel",
    market = "player_points",
  ) => ({
    recorded_at: at,
    observed_at: at,
    payload: {
      book,
      market,
      outcomes: lines.flatMap(([point, over, under]) => [
        { name: "Over", description: "Sample Guard", point, price: over },
        { name: "Under", description: "Sample Guard", point, price: under },
      ]),
    },
  });
  const h = lineHistory(
    [
      snap("2027-01-10T18:00:00Z", [[21.5, -110, -110]]),
      snap("2027-01-10T12:00:00Z", [[20.5, -115, -105]]),
      snap("2027-01-10T19:00:00Z", [[21.5, -110, -110]]), // unchanged
      snap("2027-01-10T20:00:00Z", [
        [17.5, -300, 220],
        [21.5, -120, 100],
        [25.5, 200, -260],
      ]), // alternates
      snap("2027-01-10T20:30:00Z", [[22.5, -110, -110]], "DraftKings"),
      snap(
        "2027-01-10T20:30:00Z",
        [[6.5, -110, -110]],
        "FanDuel",
        "player_assists",
      ),
    ],
    "sample guard",
    "player_points",
  );
  assert.deepEqual(
    h.map((p) => [p.at.slice(11, 16), p.line, p.over, p.under]),
    [
      ["12:00", 20.5, -115, -105],
      ["18:00", 21.5, -110, -110],
      ["20:00", 21.5, -120, 100],
    ],
  );
});

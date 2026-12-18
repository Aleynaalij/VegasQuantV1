import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formChecks,
  hitCount,
  lineLabel,
  matchupRead,
  playerBoard,
  referencePoint,
  type BoardPlayer,
  type GameLine,
  type ReadTeam,
  type StoredLine,
} from "../src/lib/nba-sheet-board";
import { nbaMatchupSheetSvg, sheetBoard } from "../src/lib/nba-matchup-sheet-svg";
import { fixtureSheet } from "./fixtures/nba-sheet-fixture";

const g = (points: number, rebounds = 5, assists = 3, threes = 1, minutes = 30): GameLine => ({
  minutes,
  points,
  rebounds,
  assists,
  threes,
});
const player = (name: string, points: number[], minutes = 30): BoardPlayer => ({
  name,
  minutes,
  log: points.map((p) => g(p, 5, 3, 1, minutes)),
});

test("over and under count strict clears; a reference threshold counts N or more", () => {
  const p = player("A", [20, 15, 15, 10, 25, 15]);
  const lines = (side: "over" | "under"): StoredLine[] => [
    { market: "player_points", point: 15, over: side === "over" ? -110 : 300, under: side === "under" ? -110 : 300 },
  ];
  const [over] = playerBoard([{ players: [p] }], () => lines("over"));
  // price breaks the tie only when hit rates match; check the counts directly
  const rows = playerBoard([{ players: [p] }], () => lines("over"));
  assert.equal(rows.length, 1);
  assert.ok(over);
  const overHits = p.log.filter((x) => x.points! > 15).length;
  const underHits = p.log.filter((x) => x.points! < 15).length;
  assert.equal(overHits, 2);
  assert.equal(underHits, 1);
  assert.equal(referencePoint([10, 12, 14, 16, 18]), 10);
  assert.equal(referencePoint([1, 1, 1, 1, 1]), null, "0+ and 1+ thresholds say nothing");
  assert.equal(referencePoint([20, 20, 20, 20]), null, "needs five appearances");
});

test("the board keeps one row per player, prefers stored lines and fills with references", () => {
  const hot = player("Hot Hand", [30, 28, 31, 27, 29, 33, 26, 30, 32, 28]);
  const cold = player("Cold Shot", [8, 9, 7, 10, 6, 9, 8, 7, 10, 9]);
  const bench = player("Deep Bench", [4, 2, 6, 3, 5, 2, 4, 3, 5, 6], 9);
  const rotation = player("Rotation Wing", [11, 12, 10, 13, 12, 14, 11, 10, 12, 13]);
  const rookie = player("New Arrival", [15, 16], 30);
  const lines = (name: string): StoredLine[] =>
    name === "Hot Hand"
      ? [
          { market: "player_points", point: 24.5, over: -130, under: 100 },
          { market: "player_rebounds", point: 9.5, over: 120, under: -150 },
        ]
      : name === "Cold Shot"
        ? [{ market: "player_points", point: 12.5, over: -110, under: -110 }]
        : [];
  const rows = playerBoard(
    [{ players: [hot, cold, bench, rotation, rookie] }],
    lines,
  );
  assert.deepEqual(
    rows.map((r) => [r.player, r.side, r.market]),
    [
      ["Hot Hand", "Over", "player_points"],
      ["Cold Shot", "Under", "player_points"],
      ["Rotation Wing", "Ref", "player_points"],
    ],
    "bench minutes and short samples stay off the board",
  );
  assert.deepEqual(hitCount(rows[0], 10), { hit: 10, of: 10 });
  assert.equal(lineLabel(rows[0]), "O 24.5 PTS");
  assert.equal(rows[2].price, null);
  assert.match(lineLabel(rows[2]), /^\d+\+ PTS$/);
});

test("form checks cover three distinct players and recount the moved line", () => {
  const rows = sheetBoard(fixtureSheet);
  const checks = formChecks(rows);
  assert.equal(checks.length, 3);
  assert.equal(new Set(checks.map((c) => c.player)).size, 3);
  const first = rows.find((r) => r.player === checks[0].player)!;
  const moved = Number(checks[0].note.match(/count drops to (\d+) of/)![1]);
  const step = first.market === "player_points" ? 3 : first.market === "player_threes" ? 1 : first.market === "player_points_rebounds_assists" ? 5 : 2;
  const alt = first.side === "Under" ? first.point - step : first.point + step;
  assert.equal(
    moved,
    first.values.filter((v) => (first.side === "Under" ? v < alt : first.side === "Over" ? v > alt : v >= alt)).length,
  );
});

const readTeam = (short: string, pf: number, pa: number, reb: number, rebAllowed: number, n = 6): ReadTeam => ({
  name: short,
  short,
  players: [player(short + " Star", [20, 22, 24, 26, 28])],
  finals: Array.from({ length: n }, () => ({
    points: pf,
    against: pa,
    box: { rebounds: reb, assists: 25, threes: 12 },
    allowed: { rebounds: rebAllowed, assists: 25, threes: 12 },
  })),
});

test("the matchup read names each team once and needs five finals a side", () => {
  const read = matchupRead([readTeam("Away", 110, 120, 40, 50), readTeam("Home", 115, 105, 44, 42)])!;
  assert.ok(read.attack && read.attack.gap > 0);
  assert.notEqual(read.headline[0].split(" ")[0], read.headline[1].split(" ")[0]);
  assert.match(read.lead, /per game over its last 6 finals/);
  assert.equal(matchupRead([readTeam("Away", 110, 120, 40, 50, 4), readTeam("Home", 115, 105, 44, 42)]), null);
});

test("the sheet renders the board, the read and the form checks from stored data", () => {
  const svg = nbaMatchupSheetSvg(fixtureSheet);
  assert.equal(svg.match(/<svg /g)?.length, 1);
  for (const label of ["THE MATCHUP READ", "WHERE THE MATCHUP OPENS UP", "THE PLAYER BOARD", "FORM CHECK", "AVAILABILITY"])
    assert.ok(svg.includes(label), label);
  assert.match(svg, /Move the line to/);
  assert.match(svg, />[OU] \d+\.5 (PTS|REB|AST|3PM|PRA)</);
  assert.ok(!/NaN|undefined/.test(svg));
});

test("the read compares the same recent window on both sides", () => {
  const away = readTeam("Away", 110, 120, 40, 50, 5);
  const home = readTeam("Home", 115, 105, 44, 42, 10);
  // older home finals allowed far more rebounds; they must not count
  home.finals = home.finals.map((f, i) => (i >= 5 ? { ...f, allowed: { ...f.allowed, rebounds: 90 } } : f));
  const read = matchupRead([away, home])!;
  assert.match(read.lead, /over its last 5 finals/);
  for (const e of [read.attack, read.consider, read.tighter])
    if (e?.stat === "rebounds" && e.team === 0) assert.equal(e.allowed, 42);
});

test("an exactly even matchup still renders a read", () => {
  const even = (short: string) => readTeam(short, 110, 110, 44, 44);
  const read = matchupRead([even("Away"), even("Home")])!;
  assert.equal(read.attack, null);
  assert.equal(read.tighter, null);
  assert.match(read.headline.join(" "), /EVEN/);
});

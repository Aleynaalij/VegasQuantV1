import assert from "node:assert/strict";
import test from "node:test";
import {
  basisGames,
  buildNbaSheetRows,
  rescoreRow,
  statValue,
  type NbaSheetData,
  type NbaSheetGameLog,
} from "../src/lib/nba-cheat-sheet-build";
import {
  lineLabel,
  meetsFloor,
  sheetFilters,
  sheetQuery,
  sheetRows,
  type CheatSheetFilters,
} from "../src/lib/nba-cheat-sheet-contract";

// Synthetic players and teams only.
const TIP = "2026-12-20T00:00:00Z";
const day = (n: number) =>
  new Date(Date.parse(TIP) - n * 86400000).toISOString();
const log = (
  n: number,
  opp: string,
  home: boolean,
  full: (number | null)[],
  q1: (number | null)[] | null = [6, 2, 1],
): NbaSheetGameLog => ({ g: `g${n}`, at: day(n), opp, home, full, q1 });
// pts, reb, ast, 3pm, stl, blk, tov
const logs = [
  log(1, "AAA", true, [30, 8, 6, 3, 2, 1, 3]),
  log(2, "BBB", false, [22, 10, 4, 2, 1, 0, 2]),
  log(3, "CCC", true, [26, 7, 5, 4, 0, 2, 4]),
  log(4, "BBB", false, [18, 9, 7, 1, 3, 1, 1]),
  log(5, "DDD", true, [35, 12, 3, 5, 1, 1, 2]),
  log(6, "EEE", false, [24, 6, 8, 2, 2, 0, 3]),
  log(7, "AAA", true, [28, 11, 4, 3, 1, 3, 5], null),
];
const data: NbaSheetData = {
  games: [
    {
      id: "tonight",
      matchup: "BBB @ HHH",
      away: "Bravo Fixtures",
      home: "Hotel Fixtures",
      awayAbbr: "BBB",
      homeAbbr: "HHH",
      tipoff: TIP,
    },
  ],
  players: [
    {
      id: "101",
      name: "Avery Sample",
      gameId: "tonight",
      team: "HHH",
      opp: "BBB",
      home: true,
      log: logs,
    },
  ],
  quotes: [
    {
      athleteId: "101",
      gameId: "tonight",
      market: "points",
      side: "over",
      line: 21.5,
      book: "Book One",
      price: -115,
      observedAt: day(0.1),
      current: true,
    },
    {
      athleteId: "101",
      gameId: "tonight",
      market: "points",
      side: "under",
      line: 21.5,
      book: "Book One",
      price: -105,
      observedAt: day(0.1),
      current: true,
    },
    {
      athleteId: "101",
      gameId: "tonight",
      market: "pra",
      side: "over",
      line: 38.5,
      book: "Book Two",
      price: 110,
      observedAt: day(0.5),
      current: false,
    },
  ],
};
const base: CheatSheetFilters = {
  period: "full",
  side: "",
  games: [],
  markets: [],
  books: [],
  min: 0,
  basis: "recent",
  lines: "main",
};

test("combo props add their parts and need every part recorded", () => {
  assert.equal(statValue(logs[0], "pra", "full"), 44);
  assert.equal(statValue(logs[0], "stocks", "full"), 3);
  assert.equal(statValue(logs[0], "ra", "q1"), 3);
  assert.equal(statValue(logs[6], "points", "q1"), null);
  assert.equal(
    statValue({ ...logs[0], full: [30, null, 6, 3, 2, 1, 3] }, "pr", "full"),
    null,
  );
});

test("basis picks recent, versus-opponent or same-venue games before tip-off", () => {
  const p = data.players[0];
  const before = Date.parse(TIP);
  assert.equal(basisGames(p, "recent", before).length, 7);
  assert.deepEqual(
    basisGames(p, "vs", before).map((g) => g.g),
    ["g2", "g4"],
  );
  assert.deepEqual(
    basisGames(p, "split", before).map((g) => g.g),
    ["g1", "g3", "g5", "g7"],
  );
  assert.equal(
    basisGames(
      { ...p, log: [...logs, log(-1, "BBB", true, [1, 1, 1, 1, 1, 1, 1])] },
      "recent",
      before,
    ).length,
    7,
  );
});

test("main lines keep every book quote and add research lines for unlisted props", () => {
  const rows = buildNbaSheetRows(data, { basis: "recent", lines: "main" });
  const pts = rows.filter((r) => r.market === "points" && r.period === "full");
  assert.deepEqual(
    pts.map((r) => [r.side, r.line, r.book, r.price, r.status]),
    [
      ["over", 21.5, "Book One", -115, "current"],
      ["under", 21.5, "Book One", -105, "current"],
    ],
  );
  assert.equal(pts[0].hits, 6);
  assert.equal(pts[0].sample, 7);
  // An old quote keeps its book but never shows a price.
  const pra = rows.find((r) => r.market === "pra" && r.period === "full");
  assert.deepEqual(
    [pra?.book, pra?.price, pra?.status],
    ["Book Two", null, "stale"],
  );
  // No book lists steals: a research line at the median + 0.5, both sides.
  const stl = rows.filter((r) => r.market === "steals");
  assert.deepEqual(
    stl.map((r) => [r.side, r.line, r.status]),
    [
      ["over", 1.5, "reference"],
      ["under", 1.5, "reference"],
    ],
  );
  // First quarter: research lines from the six games with a recorded quarter.
  const q1 = rows.find(
    (r) => r.period === "q1" && r.market === "points" && r.side === "over",
  );
  assert.equal(q1?.sample, 6);
  assert.ok(new Set(rows.map((r) => r.id)).size === rows.length);
});

test("alternate lines cover the player's range plus the toughest rung he always cleared", () => {
  const rows = buildNbaSheetRows(data, { basis: "recent", lines: "alt" });
  const overs = rows.filter(
    (r) => r.market === "points" && r.side === "over" && r.period === "full",
  );
  // Range 18-35: 15+ cleared every game; 20+ … 35+ were reached at least once.
  assert.deepEqual(
    overs.map((r) => r.line),
    [14.5, 19.5, 24.5, 29.5, 34.5],
  );
  assert.deepEqual([overs[0].hits, overs[0].sample], [7, 7]);
  assert.equal(lineLabel(overs[0]), "15+ Points");
  const unders = rows.filter(
    (r) => r.market === "points" && r.side === "under" && r.period === "full",
  );
  assert.equal(unders.at(-1)?.line, 39.5);
  assert.ok(
    rows.every((r) => r.alt && r.status === "reference" && r.price === null),
  );
});

test("versus opponent needs two games for a 100% floor; recent form needs five", () => {
  const vs = buildNbaSheetRows(data, { basis: "vs", lines: "alt" });
  const hit = vs.find(
    (r) => r.market === "rebounds" && r.side === "over" && r.line === 7.5,
  );
  assert.deepEqual([hit?.hits, hit?.sample], [2, 2]);
  assert.ok(hit && meetsFloor(hit, 100));
  assert.ok(
    sheetRows(vs, { ...base, basis: "vs", lines: "alt", min: 100 }).length > 0,
  );
  const recent = buildNbaSheetRows(
    { ...data, players: [{ ...data.players[0], log: logs.slice(0, 4) }] },
    { basis: "recent", lines: "alt" },
  );
  assert.equal(
    sheetRows(recent, { ...base, lines: "alt", min: 100 }).length,
    0,
  );
});

test("any line re-scores a row and picks up a stored price at that line", () => {
  const rows = buildNbaSheetRows(data, { basis: "recent", lines: "alt" });
  const row = rows.find(
    (r) => r.market === "points" && r.side === "over" && r.line === 19.5,
  )!;
  const moved = rescoreRow(data, row, 27.5)!;
  assert.deepEqual(
    [moved.line, moved.hits, moved.sample, moved.status, moved.price],
    [27.5, 3, 7, "reference", null],
  );
  const priced = rescoreRow(data, row, 21.5)!;
  assert.deepEqual(
    [priced.book, priced.price, priced.status, priced.alt],
    ["Book One", -115, "current", false],
  );
  assert.equal(rescoreRow(data, row, -1), null);
});

test("basis and line type round-trip through the query string", () => {
  const f: CheatSheetFilters = {
    ...base,
    basis: "split",
    lines: "alt",
    min: 80,
    markets: ["pra", "stocks"],
  };
  assert.deepEqual(sheetFilters(sheetQuery(f)), f);
  assert.deepEqual(sheetFilters(new URLSearchParams()), { ...base });
  assert.equal(sheetFilters(new URLSearchParams("basis=season")), null);
  assert.equal(sheetFilters(new URLSearchParams("lines=ladder")), null);
});

test("a first-quarter line never borrows a full-game price", () => {
  const rows = buildNbaSheetRows(data, { basis: "recent", lines: "alt" });
  const q1 = rows.find(
    (r) => r.period === "q1" && r.market === "points" && r.side === "over",
  )!;
  const moved = rescoreRow(data, q1, 21.5)!;
  assert.deepEqual(
    [moved.book, moved.price, moved.status],
    [null, null, "reference"],
  );
});

test("row ids change when a price or capture time changes on the same line", () => {
  const id = (d: NbaSheetData) =>
    buildNbaSheetRows(d, { basis: "recent", lines: "main" }).find(
      (r) => r.book === "Book One" && r.side === "over",
    )!.id;
  const before = id(data);
  const repriced = {
    ...data,
    quotes: data.quotes.map((q, i) => (i === 0 ? { ...q, price: -130 } : q)),
  };
  const recaptured = {
    ...data,
    quotes: data.quotes.map((q, i) =>
      i === 0 ? { ...q, observedAt: day(0.05) } : q,
    ),
  };
  assert.notEqual(id(repriced), before);
  assert.notEqual(id(recaptured), before);
  assert.equal(id(structuredClone(data)), before);
});

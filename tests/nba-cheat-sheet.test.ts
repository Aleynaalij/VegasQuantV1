import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {
  buildCheatSheetRow,
  type SheetAppearance,
  type SheetLine,
} from "../src/lib/nba-cheat-sheet-scoring";
import {
  buildCheatSheetExportSvg,
  renderCheatSheetExportPng,
} from "../src/lib/cheat-sheet-export";
import {
  sheetFilters,
  retainSheetFilters,
  sheetRows,
  type CheatSheetRow,
} from "../src/lib/nba-cheat-sheet-contract";

const asOf = Date.parse("2026-12-17T20:00:00Z");
const line: SheetLine = {
  gameId: "today",
  athleteId: "a",
  market: "points",
  period: "full",
  side: "under",
  line: 25,
  quote: {
    book: "Fixture Book",
    price: -110,
    observedAt: "2026-12-17T19:55:00Z",
  },
};
const g = (
  gameId: string,
  value: number | null,
  period: SheetAppearance["period"] = "full",
): SheetAppearance => ({
  gameId,
  value,
  period,
  athleteId: "a",
  market: "points",
  completedAt: "2026-12-16T20:00:00Z",
});
const row: CheatSheetRow = {
  id: "one",
  gameId: "today",
  player: "Fixture <Player>",
  matchup: "A @ B",
  period: "full",
  market: "points",
  side: "under",
  line: 25,
  book: "Fixture Book",
  price: -110,
  observedAt: "2026-12-17T19:55:00Z",
  hits: 1,
  misses: 1,
  pushes: 1,
  sample: 3,
  status: "current",
};
test("scoring excludes missing and Q1 observations; pushes are not unders", () => {
  const score = buildCheatSheetRow(
    line,
    [g("a", 23), g("b", 25), g("c", 27), g("d", null), g("e", 2, "q1")],
    { asOf, maxAgeMs: 3_600_000 },
  );
  assert.deepEqual(
    [score?.hits, score?.misses, score?.pushes, score?.sample, score?.missing],
    [1, 1, 1, 3, 1],
  );
});
test("stale/future quote handling and verified quarter scope", () => {
  assert.equal(
    buildCheatSheetRow(line, [], { asOf, maxAgeMs: 1 })?.price,
    null,
  );
  assert.equal(
    buildCheatSheetRow(line, [], { asOf, maxAgeMs: 1 })?.status,
    "stale",
  );
  assert.equal(
    buildCheatSheetRow(line, [], { asOf: asOf - 3600000, maxAgeMs: 3_600_000 })
      ?.status,
    "unavailable",
  );
  assert.equal(
    buildCheatSheetRow({ ...line, period: "q1", market: "threes" }, [], {
      asOf,
      maxAgeMs: 1,
    }),
    null,
  );
  assert.equal(
    buildCheatSheetRow(
      { ...line, period: "q1", quote: null },
      [g("a", 2, "q1")],
      { asOf, maxAgeMs: 1 },
    )?.status,
    "reference",
  );
});
test("conflicting duplicate appearance never turns into a hit", () => {
  assert.equal(
    buildCheatSheetRow(line, [g("a", 24), g("a", 26)], {
      asOf,
      maxAgeMs: 3_600_000,
    })?.sample,
    0,
  );
});
test("export and page use identical period, side, market and sportsbook filters", () => {
  const filter = sheetFilters(
    new URLSearchParams({
      period: "full",
      book: "Fixture Book",
      side: "under",
      market: "points",
    }),
  );
  assert.ok(filter);
  assert.deepEqual(
    sheetRows(
      [
        row,
        { ...row, id: "two", period: "q1" },
        { ...row, id: "three", side: "over" },
      ],
      filter,
    ),
    [row],
  );
  assert.equal(sheetFilters(new URLSearchParams({ period: "garbage" })), null);
});
test("branded PNG carries provenance and hides stale prices", async () => {
  const input = {
    slate: "2026-12-17",
    filters: "Full Game · Recent form",
    rows: [row, { ...row, price: -999, status: "stale" } as CheatSheetRow],
  };
  const svg = buildCheatSheetExportSvg(input);
  assert.match(svg, /VEGAS QUANT/);
  assert.match(svg, /Fixture &lt;Player&gt;/);
  assert.match(svg, /-110/);
  assert.doesNotMatch(svg, /-999/);
  assert.match(svg, /Pushes: 1/);
  const png = await renderCheatSheetExportPng(input);
  const meta = await sharp(png).metadata();
  assert.equal(meta.format, "png");
  assert.equal(meta.width, 900);
});

test("anonymous data and PNG requests fail before reading member research", async () => {
  const { GET } = await import("../src/app/api/nba/cheat-sheet/route");
  for (const suffix of ["", "?format=png"]) {
    const response = await GET(
      new Request("https://example.invalid/api/nba/cheat-sheet" + suffix),
    );
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
});


test("refresh keeps available selections and clears an outgoing game", () => {
  const updated = { ...row, gameId: "next", price: -115 };
  const filters = {
    period: row.period, game: row.gameId, market: row.market,
    side: row.side, book: row.book ?? "",
  };
  assert.deepEqual(retainSheetFilters([row], filters), filters);
  const retained = retainSheetFilters([updated], filters);
  assert.deepEqual(retained, { ...filters, game: "" });
  assert.deepEqual(sheetRows([updated], retained), [updated]);
  assert.equal(retainSheetFilters([updated], { ...filters, period: "q1" }).period, "q1");
});


test("a late-evening sheet anchors to tomorrow after the last tipoff", async () => {
  const { nextUpcomingGame } = await import("../src/lib/nba-tonight");
  const now = Date.parse("2026-12-18T03:30:00Z"); // Thu 10:30 p.m. Eastern
  const pool = [
    { id: "started", tipoff: "2026-12-18T03:00:00Z", tipoff_tbd: false },
    { id: "unknown", tipoff: "2026-12-18T04:00:00Z", tipoff_tbd: true },
    { id: "next", tipoff: "2026-12-19T00:00:00Z", tipoff_tbd: false },
  ];
  assert.equal(nextUpcomingGame(pool, now)?.id, "next");
  assert.equal(nextUpcomingGame(pool.slice(0, 2), now), undefined);
});

import test from "node:test";
import assert from "node:assert/strict";
import type { CheatSheetFilters, CheatSheetRow } from "../src/lib/nba-cheat-sheet-contract";
import {
  BOARD_PAGE,
  LADDER_RUNGS,
  SPOTLIGHT_MAX,
  ladderGroups,
  sheetLoosen,
  sheetPages,
  sheetTemplate,
} from "../src/lib/cheat-sheet-template";
import { buildCheatSheetExportSvg } from "../src/lib/cheat-sheet-export";

const base: CheatSheetFilters = {
  period: "full",
  side: "",
  games: [],
  markets: [],
  books: [],
  min: 100,
  basis: "recent",
  lines: "main",
};
const markets = ["points", "rebounds", "assists"] as const;
/** Synthetic rows: fictional players spread over `games` games, alternating sides and props. */
function rows(n: number, games: number, f: Partial<CheatSheetRow> = {}): CheatSheetRow[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `r${i}`,
    gameId: `g${i % games}`,
    player: `Sample Player ${i}`,
    team: i % 2 ? `H${i % games}` : `A${i % games}`,
    matchup: `A${i % games} @ H${i % games}`,
    period: "full",
    market: markets[i % markets.length],
    side: i % 2 ? "under" : "over",
    line: 10.5 + i,
    book: "Sample Book",
    price: -110,
    observedAt: "2026-12-17T19:55:00Z",
    hits: 9,
    misses: 1,
    pushes: 0,
    sample: 10,
    status: "current",
    basis: "recent",
    ...f,
  }));
}

test("every answer combination lands in a layout that renders every row", () => {
  const seen = new Set<string>();
  for (const sport of ["nba", "nhl"] as const)
    for (const side of ["", "over", "under"] as const)
      for (const period of ["full", "q1"] as const)
        for (const lines of ["main", "alt"] as const)
          for (const basis of ["recent", "vs", "split"] as const)
            for (const min of [0, 80, 100] as const)
              for (const count of [0, 1, SPOTLIGHT_MAX, SPOTLIGHT_MAX + 1, 40])
                for (const games of [1, 3]) {
                  if (sport === "nhl" && (period === "q1" || lines === "alt" || basis !== "recent"))
                    continue;
                  const f: CheatSheetFilters = { ...base, side, period, lines, basis, min };
                  const list = rows(count, games, {
                    period,
                    basis,
                    ...(side ? { side } : {}),
                    ...(lines === "alt" ? { alt: true, status: "reference", price: null } : {}),
                  });
                  const t = sheetTemplate(f, list, sport);
                  seen.add(t.id);
                  const pages = sheetPages(t, list);
                  assert.ok(pages.length >= 1, t.id);
                  if (!count) assert.equal(t.body, "empty");
                  else if (t.body !== "ladder")
                    assert.deepEqual(pages.flat().map((r) => r.id), list.map((r) => r.id), t.id);
                  pages.forEach((page, i) => {
                    const svg = buildCheatSheetExportSvg({
                      slate: "2026-12-17",
                      filters: "Sample answers",
                      rows: page,
                      sport,
                      answers: f,
                      template: t,
                      page: i,
                      pages: pages.length,
                    });
                    assert.match(svg, /VEGAS QUANT/, t.id);
                    assert.match(svg, /VEGASQUANT\.APP/, t.id);
                    for (const r of page) assert.ok(svg.includes(r.player), `${t.id}: ${r.player}`);
                    if (pages.length > 1) assert.match(svg, new RegExp(`SHEET ${i + 1} OF ${pages.length}`));
                  });
                }
  // Matchup and slate sheets, each body, each basis and side, and both sports all occur.
  for (const part of ["matchup", "slate", "empty", "spotlight", "board", "ladder", "vs", "split", "both", "nhl"])
    assert.ok([...seen].some((id) => id.split("-").includes(part)), part);
});

test("the template follows the answers", () => {
  const one = sheetTemplate({ ...base, games: ["g0"], markets: ["points"], side: "over" }, rows(8, 1));
  assert.equal(one.scope, "matchup");
  assert.equal(one.body, "board");
  assert.equal(one.title, "PERFECT LAST 10 · POINTS OVERS");
  assert.equal(one.kicker, "NBA / FULL GAME / MAIN LINES / MATCHUP SHEET");
  const slate = sheetTemplate({ ...base, min: 80, basis: "vs" }, rows(30, 3));
  assert.equal(slate.scope, "slate");
  assert.equal(slate.side, "both");
  assert.equal(slate.title, "80%+ VS OPPONENT · PROPS");
  assert.equal(sheetPages(slate, rows(30, 3)).length, Math.ceil(30 / BOARD_PAGE));
  assert.equal(sheetTemplate(base, rows(3, 2)).body, "spotlight");
  assert.equal(sheetTemplate({ ...base, lines: "alt" }, rows(3, 1), "nba").body, "ladder");
  // NHL has no alternate ladder or opponent basis.
  const nhl = sheetTemplate({ ...base, lines: "alt", basis: "vs" }, rows(3, 1), "nhl");
  assert.equal(nhl.body, "spotlight");
  assert.equal(nhl.basis, "recent");
  assert.deepEqual(sheetPages(sheetTemplate(base, []), []), [[]]);
});

test("a ladder keeps the toughest perfect rung of each player", () => {
  const rungs = Array.from({ length: 10 }, (_, i) => ({
    ...rows(1, 1)[0],
    id: `rung${i}`,
    side: "over" as const,
    alt: true,
    line: 15 + i,
    hits: i <= 7 ? 10 : 6,
  }));
  const [group] = ladderGroups(rungs);
  assert.equal(group.length, LADDER_RUNGS);
  assert.ok(group.some((r) => r.id === "rung7"));
  assert.deepEqual(group.map((r) => r.line), [...group.map((r) => r.line)].sort((a, b) => a - b));
});

test("an empty sheet names the looser answers that would fill it", () => {
  const f: CheatSheetFilters = { ...base, markets: ["points"], side: "under", books: ["Sample Book"] };
  const options = sheetLoosen(f, (next) => (next.min === 100 && next.side ? 0 : 5));
  assert.deepEqual(options.map((o) => o.label), ["80% or better", "Show everything", "Overs and unders"]);
  assert.equal(options[0].filters.min, 80);
  const svg = buildCheatSheetExportSvg({
    slate: "2026-12-17",
    filters: "Sample answers",
    rows: [],
    answers: f,
    template: sheetTemplate(f, []),
    loosen: options,
  });
  assert.match(svg, /NOTHING CLEARS THIS BAR TONIGHT/);
  assert.match(svg, /80% or better/);
});

test("a ladder rung moved onto a quoted line shows that quote's provenance", () => {
  const f: CheatSheetFilters = { ...base, lines: "alt", min: 0 };
  const ref = { alt: true, status: "reference" as const, price: null, book: null, observedAt: null };
  const ladder = [
    { ...rows(1, 1)[0], ...ref, id: "a", side: "over" as const, line: 14.5 },
    { ...rows(1, 1)[0], id: "b", side: "over" as const, line: 21.5, price: -115 },
    { ...rows(1, 1)[0], id: "c", side: "over" as const, line: 24.5, price: -999, status: "stale" as const },
  ];
  const t = sheetTemplate(f, ladder, "nba");
  assert.equal(t.body, "ladder");
  const svg = buildCheatSheetExportSvg({ slate: "2026-12-17", filters: "Sample", rows: ladder, answers: f, template: t });
  assert.match(svg, />Sample Book -115</);
  assert.match(svg, />Price withheld</);
  assert.match(svg, />No price</);
  assert.doesNotMatch(svg, /-999/);
  assert.match(svg, /Rungs on a sportsbook line show its stored quote/);
  assert.doesNotMatch(svg, /Alternate lines carry no stored sportsbook price/);
});

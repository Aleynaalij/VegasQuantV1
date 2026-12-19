import {
  marketLabels,
  type CheatSheetFilters,
  type CheatSheetRow,
} from "./nba-cheat-sheet-contract";
import type { SheetMarket } from "./nba-cheat-sheet-scoring";

/**
 * Which layout a generated cheat sheet lands in. Every combination of answers has one:
 *  - scope: one game gets the matchup header (both teams, tip-off); two or more get the slate strip.
 *  - body: up to SPOTLIGHT_MAX lines are large spotlight cards; more are the player board; alternate
 *    lines are a ladder (one row per player, each rung with its record); nothing found is the empty
 *    sheet, which says what would loosen it.
 *  - the hit columns follow the basis (last 5/last 10, versus opponent, home/road split), a 100%
 *    floor is a perfect-record sheet, a single prop names itself in the title, both sides mark each
 *    line Over or Under, and first-quarter sheets carry the research-reference band.
 * The same function runs in the browser and in the PNG routes, so the pages always agree.
 */
export type SheetScope = "matchup" | "slate";
export type SheetBody = "empty" | "spotlight" | "board" | "ladder";
export type SheetTemplate = {
  id: string;
  sport: "nba" | "nhl";
  scope: SheetScope;
  body: SheetBody;
  basis: NonNullable<CheatSheetRow["basis"]>;
  side: "over" | "under" | "both";
  /** The one prop on the sheet, or null for a mix. */
  market: SheetMarket | null;
  period: CheatSheetRow["period"];
  floor: CheatSheetFilters["min"];
  /** Lines per page (ladder: players per page). */
  perPage: number;
  title: string;
  kicker: string;
};
export const SPOTLIGHT_MAX = 4;
export const BOARD_PAGE = 16;
export const LADDER_PAGE = 10;
/** Most rungs one ladder row shows; the toughest a player cleared every game always makes it. */
export const LADDER_RUNGS = 6;

const unique = <T,>(list: readonly T[]) => [...new Set(list)];
/** One ladder row: a player's rungs for one prop and side, easiest first. */
export const ladderKey = (r: CheatSheetRow) =>
  [r.athleteId ?? r.player, r.gameId, r.period, r.market, r.side].join("|");

export function sheetTemplate(
  f: CheatSheetFilters,
  rows: readonly CheatSheetRow[],
  sport: "nba" | "nhl" = "nba",
): SheetTemplate {
  const games = unique(rows.map((r) => r.gameId));
  const markets = unique(rows.map((r) => r.market));
  const sides = unique(rows.map((r) => r.side));
  const scope: SheetScope =
    f.games.length === 1 || (rows.length > 0 && games.length === 1)
      ? "matchup"
      : "slate";
  const alt = f.lines === "alt" && sport === "nba";
  const body: SheetBody = !rows.length
    ? "empty"
    : alt
      ? "ladder"
      : rows.length <= SPOTLIGHT_MAX
        ? "spotlight"
        : "board";
  const market =
    f.markets.length === 1
      ? (f.markets[0] as SheetMarket)
      : markets.length === 1 && rows.length
        ? markets[0]
        : null;
  const side =
    f.side || (sides.length === 1 && rows.length ? sides[0] : "both");
  const basis = sport === "nhl" ? "recent" : f.basis;
  const floor = f.min;
  const prop = market ? marketLabels[market].toUpperCase() : "PROPS";
  const sideWord =
    side === "over" ? " OVERS" : side === "under" ? " UNDERS" : "";
  const window =
    basis === "vs"
      ? "VS OPPONENT"
      : basis === "split"
        ? "HOME/ROAD SPLITS"
        : "LAST 10";
  const title =
    (floor === 100
      ? `PERFECT ${window}`
      : floor === 80
        ? `80%+ ${window}`
        : `TOP HIT RATES · ${window}`) + ` · ${prop}${sideWord}`;
  const kicker = [
    sport === "nhl" ? "NHL" : "NBA",
    f.period === "q1" ? "1ST QUARTER" : "FULL GAME",
    alt ? "ALTERNATE LINES" : "MAIN LINES",
    scope === "matchup" ? "MATCHUP SHEET" : "SLATE SHEET",
  ].join(" / ");
  return {
    id: [
      sport,
      scope,
      body,
      basis,
      side,
      market ? "single" : "mixed",
      f.period,
      `floor${floor}`,
    ].join("-"),
    sport,
    scope,
    body,
    basis,
    side,
    market,
    period: f.period,
    floor,
    perPage:
      body === "ladder" ? LADDER_PAGE : body === "spotlight" ? SPOTLIGHT_MAX : BOARD_PAGE,
    title,
    kicker,
  };
}

/** Ladder rows grouped per player, prop and side, easiest rung first, capped at LADDER_RUNGS. */
export function ladderGroups(rows: readonly CheatSheetRow[]) {
  const groups = new Map<string, CheatSheetRow[]>();
  for (const r of rows) {
    const k = ladderKey(r);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.values()].map((list) => {
    const sorted = [...list].sort((a, b) =>
      a.side === "over" ? a.line - b.line : b.line - a.line,
    );
    if (sorted.length <= LADDER_RUNGS) return sorted;
    // Keep the toughest rung every game cleared and the ones just past it, where the record breaks.
    let perfect = -1;
    sorted.forEach((r, i) => {
      if (r.sample > 0 && r.hits === r.sample) perfect = i;
    });
    const start = Math.max(
      0,
      Math.min(sorted.length - LADDER_RUNGS, perfect - Math.floor(LADDER_RUNGS / 2) + 1),
    );
    return sorted.slice(start, start + LADDER_RUNGS);
  });
}

/**
 * The sheet's pages, each the rows it shows (in order). Rows arrive best first (sheetRows); a
 * ladder keeps that order by each player's best rung. An empty sheet is one page with no rows.
 */
export function sheetPages(
  t: SheetTemplate,
  rows: readonly CheatSheetRow[],
): CheatSheetRow[][] {
  if (!rows.length) return [[]];
  if (t.body === "ladder") {
    const groups = ladderGroups(rows);
    const pages: CheatSheetRow[][] = [];
    for (let i = 0; i < groups.length; i += t.perPage)
      pages.push(groups.slice(i, i + t.perPage).flat());
    return pages;
  }
  const pages: CheatSheetRow[][] = [];
  for (let i = 0; i < rows.length; i += t.perPage)
    pages.push(rows.slice(i, i + t.perPage));
  return pages;
}

/**
 * For an empty sheet: what each looser answer would show, so the sheet says how to widen it.
 * `count` takes the same answers with one of them relaxed.
 */
export function sheetLoosen(
  f: CheatSheetFilters,
  count: (f: CheatSheetFilters) => number,
) {
  const options: { label: string; count: number; filters: CheatSheetFilters }[] = [];
  const add = (label: string, next: CheatSheetFilters) =>
    options.push({ label, count: count(next), filters: next });
  if (f.min === 100) add("80% or better", { ...f, min: 80 });
  if (f.min) add("Show everything", { ...f, min: 0 });
  if (f.markets.length) add("Every prop", { ...f, markets: [] });
  if (f.games.length) add("Every game", { ...f, games: [] });
  if (f.side) add("Overs and unders", { ...f, side: "" });
  if (f.books.length) add("Every sportsbook", { ...f, books: [] });
  return options.filter((o) => o.count > 0);
}

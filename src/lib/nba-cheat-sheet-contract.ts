import type { SheetMarket, SheetPeriod } from "./nba-cheat-sheet-scoring";

export type CheatSheetRow = {
  id: string;
  gameId: string;
  player: string;
  matchup: string;
  period: SheetPeriod;
  market: SheetMarket;
  side: "over" | "under";
  line: number;
  book: string | null;
  price: number | null;
  observedAt: string | null;
  hits: number;
  misses: number;
  pushes: number;
  sample: number;
  status: "current" | "stale" | "reference" | "unavailable";
  href?: string;
};
export type CheatSheetPayload = {
  slate: string;
  rows: CheatSheetRow[];
  quarterUnavailable?: boolean;
  /** Players on tonight's teams left out because no stored sportsbook listing verifies their current team. */
  teamUnverified?: number;
};
export type CheatSheetFilters = {
  period: SheetPeriod;
  game: string;
  market: string;
  side: string;
  book: string;
};
export const SHEET_PAGE_SIZE = 18;
export const marketLabels = {
  points: "Points",
  rebounds: "Rebounds",
  assists: "Assists",
  threes: "Made threes",
  shots: "Shots on goal",
  goals: "Goals",
} as const;
export function sheetRows(
  rows: readonly CheatSheetRow[],
  f: CheatSheetFilters,
) {
  return rows.filter(
    (r) =>
      r.status !== "unavailable" &&
      r.period === f.period &&
      (!f.game || f.game === r.gameId) &&
      (!f.market || f.market === r.market) &&
      (!f.side || f.side === r.side) &&
      (!f.book || f.book === r.book),
  );
}
export function retainSheetFilters(
  rows: readonly CheatSheetRow[],
  filters: CheatSheetFilters,
): CheatSheetFilters {
  const available = rows.filter((r) => r.period === filters.period && r.status !== "unavailable");
  const next = { ...filters };
  if (next.game && !available.some((r) => r.gameId === next.game)) next.game = "";
  if (next.market && !available.some((r) => r.market === next.market)) next.market = "";
  if (next.side && !available.some((r) => r.side === next.side)) next.side = "";
  if (next.book && !available.some((r) => r.book === next.book)) next.book = "";
  return next;
}
export function sheetFilters(p: URLSearchParams): CheatSheetFilters | null {
  const period = p.get("period") ?? "full",
    game = p.get("game") ?? "",
    market = p.get("market") ?? "",
    side = p.get("side") ?? "",
    book = p.get("book") ?? "";
  if (
    (period !== "full" && period !== "q1") ||
    (game && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(game)) ||
    (market && !Object.hasOwn(marketLabels, market)) ||
    (side && side !== "over" && side !== "under") ||
    book.length > 60
  )
    return null;
  return { period, game, market, side, book };
}
export function sheetFilterLabel(
  f: CheatSheetFilters,
  rows: readonly CheatSheetRow[],
) {
  return [
    f.period === "q1" ? "1st Quarter" : "Full Game",
    "Recent form",
    marketLabels[f.market as SheetMarket],
    f.side === "over" ? "Overs" : f.side === "under" ? "Unders" : "",
    f.game ? rows.find((r) => r.gameId === f.game)?.matchup : "",
    f.book,
  ]
    .filter(Boolean)
    .join(" · ");
}

import type { SheetMarket, SheetPeriod } from "./nba-cheat-sheet-scoring";
import type {
  NbaSheetData,
  SheetBasis,
  SheetLines,
} from "./nba-cheat-sheet-build";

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
  /** NBA rows built in the browser: the player, his team, what the rate is based on, alt line. */
  athleteId?: string;
  team?: string;
  basis?: SheetBasis;
  alt?: boolean;
};
export type CheatSheetPayload = {
  slate: string;
  rows: CheatSheetRow[];
  /** NBA: the data rows are built from for any answer (rows is then empty). */
  nba?: NbaSheetData;
  quarterUnavailable?: boolean;
  /** Players on tonight's teams left out because no stored sportsbook listing verifies their current team. */
  teamUnverified?: number;
};
/**
 * The builder's answers. Empty lists mean "all". `min` is the hit-rate floor in percent; a floor
 * above 0 also needs at least MIN_SAMPLE recorded games, so one lucky night is not "100%".
 */
export type CheatSheetFilters = {
  period: SheetPeriod;
  side: "" | "over" | "under";
  games: string[];
  markets: string[];
  books: string[];
  min: 0 | 80 | 100;
  /** What hit rates are based on; NHL is recent form only. */
  basis: SheetBasis;
  /** Sportsbook main lines or the alternate-line ladder. */
  lines: SheetLines;
};
export const MIN_SAMPLE = 5;
/** Few teams meet more than twice before spring, so versus-opponent rates need two games, not five. */
export const VS_MIN_SAMPLE = 2;
export const minSample = (r: Pick<CheatSheetRow, "basis">) =>
  r.basis === "vs" ? VS_MIN_SAMPLE : MIN_SAMPLE;
export const HIT_FLOORS = [100, 80, 0] as const;
export const SHEET_PAGE_SIZE = 18;
export const marketLabels = {
  points: "Points",
  rebounds: "Rebounds",
  assists: "Assists",
  threes: "Made threes",
  shots: "Shots on goal",
  goals: "Goals",
  pra: "Pts + Reb + Ast",
  pr: "Pts + Reb",
  pa: "Pts + Ast",
  ra: "Reb + Ast",
  steals: "Steals",
  blocks: "Blocks",
  stocks: "Steals + Blocks",
  turnovers: "Turnovers",
} as const;
/** "Over 24.5 Points", or "25+ Points" for an alternate over. */
export function lineLabel(r: Pick<CheatSheetRow, "side" | "line" | "market" | "alt">) {
  const m = marketLabels[r.market];
  return r.alt && r.side === "over" && Number.isInteger(r.line + 0.5)
    ? `${r.line + 0.5}+ ${m}`
    : `${r.side === "over" ? "Over" : "Under"} ${r.line} ${m}`;
}
const pct = (r: CheatSheetRow) => (r.sample ? r.hits / r.sample : 0);
/** The hit-rate answer alone: at least MIN_SAMPLE recorded games at or above the floor. */
export function meetsFloor(r: CheatSheetRow, min: CheatSheetFilters["min"]) {
  return !min || (r.sample >= minSample(r) && pct(r) * 100 >= min);
}
/**
 * Rows each builder step can offer, given the answers before it: side, period and hit rate first,
 * then games, then props. So every tile counts lines that can actually reach the sheet.
 */
export function sheetSteps(
  rows: readonly CheatSheetRow[],
  f: CheatSheetFilters,
) {
  const live = rows.filter(
    (r) =>
      r.status !== "unavailable" &&
      r.period === f.period &&
      (!f.side || r.side === f.side) &&
      meetsFloor(r, f.min),
  );
  const inGames = live.filter(
    (r) => !f.games.length || f.games.includes(r.gameId),
  );
  const inMarkets = inGames.filter(
    (r) => !f.markets.length || f.markets.includes(r.market),
  );
  return { live, inGames, inMarkets };
}
/**
 * Drop later answers an earlier change took away (a prop no chosen game offers, a book with none of
 * the chosen props), so a hidden selection never empties the sheet. Leaves "all" as all.
 */
export function reconcileSheetFilters(
  rows: readonly CheatSheetRow[],
  f: CheatSheetFilters,
): CheatSheetFilters {
  const live = sheetSteps(rows, { ...f, games: [], markets: [], books: [] }).live;
  const games = f.games.filter((g) => live.some((r) => r.gameId === g));
  const inGames = live.filter((r) => !games.length || games.includes(r.gameId));
  const markets = f.markets.filter((m) => inGames.some((r) => r.market === m));
  const inMarkets = inGames.filter(
    (r) => !markets.length || markets.includes(r.market),
  );
  const books = f.books.filter((b) => inMarkets.some((r) => r.book === b));
  return { ...f, games, markets, books };
}
/** Rows for the answers, best recent hit rate first (then the longer record, then the name). */
export function sheetRows(
  rows: readonly CheatSheetRow[],
  f: CheatSheetFilters,
) {
  return rows
    .filter(
      (r) =>
        r.status !== "unavailable" &&
        r.period === f.period &&
        (!f.games.length || f.games.includes(r.gameId)) &&
        (!f.markets.length || f.markets.includes(r.market)) &&
        (!f.side || f.side === r.side) &&
        (!f.books.length || (r.book !== null && f.books.includes(r.book))) &&
        meetsFloor(r, f.min),
    )
    .sort(
      (a, b) =>
        pct(b) - pct(a) ||
        b.sample - a.sample ||
        a.player.localeCompare(b.player) ||
        a.id.localeCompare(b.id),
    );
}
/** After a refresh, keep every answer that still has rows; drop games, props or books that left. */
export function retainSheetFilters(
  rows: readonly CheatSheetRow[],
  filters: CheatSheetFilters,
): CheatSheetFilters {
  const available = rows.filter(
    (r) => r.period === filters.period && r.status !== "unavailable",
  );
  const keep = (list: string[], has: (v: string) => boolean) => list.filter(has);
  return {
    ...filters,
    games: keep(filters.games, (g) => available.some((r) => r.gameId === g)),
    markets: keep(filters.markets, (m) => available.some((r) => r.market === m)),
    books: keep(filters.books, (b) => available.some((r) => r.book === b)),
    side:
      filters.side && available.some((r) => r.side === filters.side)
        ? filters.side
        : "",
  };
}
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
/** The same answers from a query string (repeated game, market and book params); null if invalid. */
export function sheetFilters(p: URLSearchParams): CheatSheetFilters | null {
  const period = p.get("period") ?? "full",
    side = p.get("side") ?? "",
    min = Number(p.get("min") ?? "0"),
    basis = p.get("basis") ?? "recent",
    lines = p.get("lines") ?? "main",
    games = p.getAll("game"),
    markets = p.getAll("market"),
    books = p.getAll("book");
  if (
    (period !== "full" && period !== "q1") ||
    (side && side !== "over" && side !== "under") ||
    !["recent", "vs", "split"].includes(basis) ||
    (lines !== "main" && lines !== "alt") ||
    !HIT_FLOORS.includes(min as never) ||
    games.length > 40 ||
    markets.length > 20 ||
    books.length > 20 ||
    games.some((g) => !UUID.test(g)) ||
    markets.some((m) => !Object.hasOwn(marketLabels, m)) ||
    books.some((b) => !b || b.length > 60)
  )
    return null;
  return {
    period,
    side: side as CheatSheetFilters["side"],
    games,
    markets,
    books,
    min: min as CheatSheetFilters["min"],
    basis: basis as SheetBasis,
    lines: lines as SheetLines,
  };
}
/** Query string for the answers, the inverse of sheetFilters. */
export function sheetQuery(f: CheatSheetFilters) {
  const q = new URLSearchParams({ period: f.period });
  if (f.side) q.set("side", f.side);
  if (f.min) q.set("min", String(f.min));
  if (f.basis !== "recent") q.set("basis", f.basis);
  if (f.lines !== "main") q.set("lines", f.lines);
  for (const g of f.games) q.append("game", g);
  for (const m of f.markets) q.append("market", m);
  for (const b of f.books) q.append("book", b);
  return q;
}
export function sheetFilterLabel(
  f: CheatSheetFilters,
  rows: readonly CheatSheetRow[],
) {
  const list = (items: string[], all: string, one: (v: string) => string) =>
    !items.length ? all : items.length <= 2 ? items.map(one).join(", ") : `${items.length} ${all.toLowerCase().replace(/^all /, "")}`;
  return [
    f.period === "q1" ? "1st Quarter" : "Full Game",
    f.lines === "alt" ? "Alternate lines" : "",
    `${f.min ? `${f.min}% hit rate${f.min < 100 ? "+" : ""} · ` : ""}${
      f.basis === "vs" ? "Versus opponent" : f.basis === "split" ? "Home/Away splits" : "Recent form"
    }`,
    f.side === "over" ? "Overs" : f.side === "under" ? "Unders" : "",
    list(f.markets, "All props", (m) => marketLabels[m as SheetMarket] ?? m),
    list(
      f.games,
      "All games",
      (g) => rows.find((r) => r.gameId === g)?.matchup ?? "1 game",
    ),
    list(f.books, "All books", (b) => b),
  ]
    .filter(Boolean)
    .join(" · ");
}

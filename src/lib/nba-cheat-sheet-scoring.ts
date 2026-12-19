export type SheetPeriod = "full" | "q1";
export type SheetMarket =
  | "points"
  | "rebounds"
  | "assists"
  | "threes"
  | "shots"
  | "goals"
  | "pra"
  | "pr"
  | "pa"
  | "ra"
  | "steals"
  | "blocks"
  | "stocks"
  | "turnovers";
export type SheetSport = "nba" | "nhl";
export type SheetLine = {
  gameId: string;
  athleteId: string;
  period: SheetPeriod;
  market: SheetMarket;
  side: "over" | "under";
  line: number;
  quote: null | { book: string; price: number; observedAt: string };
};
export type SheetAppearance = Pick<
  SheetLine,
  "athleteId" | "market" | "period"
> & {
  gameId: string;
  completedAt: string;
  value: number | null;
};
export function buildCheatSheetRow(
  line: SheetLine,
  appearances: readonly SheetAppearance[],
  {
    asOf,
    maxAgeMs,
    limit = 10,
  }: { asOf: number; maxAgeMs: number; limit?: number },
) {
  if (
    !Number.isFinite(asOf) ||
    !Number.isFinite(maxAgeMs) ||
    maxAgeMs < 0 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 20 ||
    !Number.isFinite(line.line) ||
    line.line < 0 ||
    (line.period === "q1" && line.market === "threes")
  )
    return null;
  const q = line.quote;
  const time = q ? Date.parse(q.observedAt) : NaN;
  const status: "reference" | "unavailable" | "stale" | "current" = !q
    ? "reference"
    : !q.book.trim() ||
        !Number.isFinite(q.price) ||
        Math.abs(q.price) < 100 ||
        !Number.isFinite(time) ||
        time > asOf
      ? "unavailable"
      : asOf - time > maxAgeMs
        ? "stale"
        : "current";
  const games = new Map<string, { time: number; value: number | null }>();
  for (const row of appearances) {
    if (
      !row.gameId ||
      row.gameId === line.gameId ||
      row.athleteId !== line.athleteId ||
      row.period !== line.period ||
      row.market !== line.market
    )
      continue;
    const seen = Date.parse(row.completedAt);
    if (!Number.isFinite(seen) || seen > asOf) continue;
    const value =
      row.value !== null && Number.isSafeInteger(row.value) && row.value >= 0
        ? row.value
        : null;
    const old = games.get(row.gameId);
    games.set(
      row.gameId,
      !old
        ? { time: seen, value }
        : old.time === seen && old.value === value
          ? old
          : { time: Math.max(old.time, seen), value: null },
    );
  }
  const window = [...games.entries()]
    .sort(([a, x], [b, y]) => y.time - x.time || a.localeCompare(b))
    .slice(0, limit);
  let hits = 0,
    misses = 0,
    pushes = 0,
    missing = 0;
  for (const [, { value }] of window) {
    if (value === null) missing++;
    else if (value === line.line) pushes++;
    else if (line.side === "over" ? value > line.line : value < line.line)
      hits++;
    else misses++;
  }
  const { quote: _quote, ...identity } = line;
  return {
    ...identity,
    status,
    hits,
    misses,
    pushes,
    missing,
    sample: hits + misses + pushes,
    windowSize: window.length,
    book: status === "current" || status === "stale" ? q!.book : null,
    observedAt:
      status === "current" || status === "stale" ? q!.observedAt : null,
    price: status === "current" ? q!.price : null,
  };
}

import type { CheatSheetRow } from "./nba-cheat-sheet-contract";
import type { SheetMarket, SheetPeriod } from "./nba-cheat-sheet-scoring";

/**
 * Everything the NBA cheat sheet needs, sent once: tonight's games, each verified player's season
 * log and every stored sportsbook quote. The browser builds rows from it for any answer (basis,
 * main or alternate lines, any line), and the PNG route rebuilds the same rows from the same data.
 */
export type SheetBasis = "recent" | "vs" | "split";
export type SheetLines = "main" | "alt";
export type NbaSheetGame = {
  id: string;
  matchup: string;
  away: string;
  home: string;
  awayAbbr: string | null;
  homeAbbr: string | null;
  tipoff: string;
};
/** Full-game stats in FULL order; first-quarter stats in Q1 order. null = not recorded. */
export type NbaSheetGameLog = {
  g: string;
  at: string;
  opp: string | null;
  home: boolean | null;
  full: (number | null)[];
  q1: (number | null)[] | null;
};
export type NbaSheetPlayer = {
  id: string;
  name: string;
  gameId: string;
  team: string;
  /** Tonight's opponent as the logs name it (abbreviation, else team name). */
  opp: string;
  home: boolean;
  log: NbaSheetGameLog[];
};
export type NbaSheetQuote = {
  athleteId: string;
  gameId: string;
  market: SheetMarket;
  side: "over" | "under";
  line: number;
  book: string;
  price: number;
  observedAt: string;
  /** Still a current quote for tonight (checked on the server against tip-off and capture time). */
  current: boolean;
};
export type NbaSheetData = {
  games: NbaSheetGame[];
  players: NbaSheetPlayer[];
  quotes: NbaSheetQuote[];
};

export const FULL = [
  "points",
  "rebounds",
  "assists",
  "threes",
  "steals",
  "blocks",
  "turnovers",
] as const;
export const Q1 = ["points", "rebounds", "assists"] as const;
type Base = (typeof FULL)[number];
const parts: Partial<Record<SheetMarket, Base[]>> = {
  points: ["points"],
  rebounds: ["rebounds"],
  assists: ["assists"],
  threes: ["threes"],
  steals: ["steals"],
  blocks: ["blocks"],
  turnovers: ["turnovers"],
  pra: ["points", "rebounds", "assists"],
  pr: ["points", "rebounds"],
  pa: ["points", "assists"],
  ra: ["rebounds", "assists"],
  stocks: ["steals", "blocks"],
};
/** Props per period, in the order the builder lists them. */
export const NBA_MARKETS: Record<SheetPeriod, SheetMarket[]> = {
  full: [
    "points",
    "rebounds",
    "assists",
    "threes",
    "pra",
    "pr",
    "pa",
    "ra",
    "steals",
    "blocks",
    "stocks",
    "turnovers",
  ],
  q1: ["points", "rebounds", "assists", "pra", "pr", "pa", "ra"],
};
/** Alternate-line rungs ("X+"), like a sportsbook's alternate ladder. */
const RUNGS: Record<SheetPeriod, Partial<Record<SheetMarket, number[]>>> = {
  full: {
    points: [5, 10, 15, 20, 25, 30, 35, 40, 45, 50],
    rebounds: [2, 4, 6, 8, 10, 12, 14, 16],
    assists: [2, 4, 6, 8, 10, 12, 14],
    threes: [1, 2, 3, 4, 5, 6, 7],
    pra: [10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60],
    pr: [10, 15, 20, 25, 30, 35, 40, 45, 50],
    pa: [10, 15, 20, 25, 30, 35, 40, 45, 50],
    ra: [4, 6, 8, 10, 12, 14, 16, 18, 20],
    steals: [1, 2, 3, 4],
    blocks: [1, 2, 3, 4, 5],
    stocks: [1, 2, 3, 4, 5, 6],
    turnovers: [1, 2, 3, 4, 5, 6],
  },
  q1: {
    points: [2, 4, 6, 8, 10, 12, 14],
    rebounds: [1, 2, 3, 4, 5, 6],
    assists: [1, 2, 3, 4, 5],
    pra: [4, 6, 8, 10, 12, 14, 16, 18, 20],
    pr: [4, 6, 8, 10, 12, 14, 16],
    pa: [4, 6, 8, 10, 12, 14, 16],
    ra: [2, 3, 4, 5, 6, 7, 8],
  },
};
export const WINDOW = 10;
export const basisLabels: Record<SheetBasis, string> = {
  recent: "Recent form",
  vs: "Versus opponent",
  split: "Home/Away splits",
};

/** One logged game's value for a prop, or null when any part of it was not recorded. */
export function statValue(
  g: NbaSheetGameLog,
  market: SheetMarket,
  period: SheetPeriod,
): number | null {
  const list = parts[market];
  if (!list) return null;
  const order: readonly string[] = period === "q1" ? Q1 : FULL;
  const stats = period === "q1" ? g.q1 : g.full;
  if (!stats) return null;
  let sum = 0;
  for (const p of list) {
    const v = stats[order.indexOf(p)];
    if (order.indexOf(p) < 0 || typeof v !== "number" || !Number.isFinite(v))
      return null;
    sum += v;
  }
  return sum;
}

const sameTeam = (a: string | null, b: string) =>
  !!a && a.trim().toLowerCase() === b.trim().toLowerCase();
/** The games a basis looks at, most recent first, before tonight. */
export function basisGames(
  p: NbaSheetPlayer,
  basis: SheetBasis,
  before: number,
) {
  return p.log
    .filter((g) => {
      const t = Date.parse(g.at);
      if (!Number.isFinite(t) || t >= before) return false;
      if (basis === "vs") return sameTeam(g.opp, p.opp);
      if (basis === "split") return g.home === p.home;
      return true;
    })
    .sort(
      (a, b) => Date.parse(b.at) - Date.parse(a.at) || a.g.localeCompare(b.g),
    )
    .slice(0, WINDOW);
}
/** The values a row is scored on (recorded games only, most recent first). */
export function basisValues(
  p: NbaSheetPlayer,
  market: SheetMarket,
  period: SheetPeriod,
  basis: SheetBasis,
  before: number,
) {
  return basisGames(p, basis, before).flatMap((g) => {
    const v = statValue(g, market, period);
    return v === null ? [] : [v];
  });
}
export function tally(
  values: readonly number[],
  side: "over" | "under",
  line: number,
) {
  let hits = 0,
    misses = 0,
    pushes = 0;
  for (const v of values)
    if (v === line) pushes++;
    else if (side === "over" ? v > line : v < line) hits++;
    else misses++;
  return { hits, misses, pushes, sample: values.length };
}

const statParam: Partial<Record<SheetMarket, string>> = {
  points: "pts",
  rebounds: "reb",
  assists: "ast",
  threes: "tpm",
  pra: "pra",
};
const rowId = (...parts: (string | number)[]) =>
  parts
    .join("|")
    .replace(/[^\w.|+-]/g, "_")
    .slice(0, 160);

/** FNV-1a: a short fingerprint that changes when a price, capture time or result changes. */
function fingerprint(v: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < v.length; i++) {
    h ^= v.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export type NbaRowOptions = {
  basis: SheetBasis;
  lines: SheetLines;
  asOf?: number;
};
/**
 * Rows for one basis and line type. Main lines: every current or last recorded sportsbook quote
 * (points, rebounds, assists, threes, PRA), plus a research line (median + 0.5) for props no book
 * lists. Alternate lines: the ladder rungs around each player's recorded range, no sportsbook price.
 */
export function buildNbaSheetRows(
  data: NbaSheetData,
  { basis, lines }: NbaRowOptions,
): CheatSheetRow[] {
  const games = new Map(data.games.map((g) => [g.id, g]));
  const rows: CheatSheetRow[] = [];
  const quoted = new Set<string>();
  const valueCache = new Map<string, number[]>();
  const values = (p: NbaSheetPlayer, m: SheetMarket, period: SheetPeriod) => {
    const key = `${p.id}|${m}|${period}`;
    let v = valueCache.get(key);
    if (!v) {
      const game = games.get(p.gameId);
      v = basisValues(
        p,
        m,
        period,
        basis,
        game ? Date.parse(game.tipoff) : Infinity,
      );
      valueCache.set(key, v);
    }
    return v;
  };
  const players = new Map(data.players.map((p) => [`${p.id}|${p.gameId}`, p]));
  const push = (
    p: NbaSheetPlayer,
    period: SheetPeriod,
    market: SheetMarket,
    side: "over" | "under",
    line: number,
    quote: NbaSheetQuote | null,
    alt: boolean,
  ) => {
    const game = games.get(p.gameId);
    if (!game) return;
    const v = values(p, market, period);
    if (!v.length) return;
    const stat = statParam[market];
    const row: Omit<CheatSheetRow, "id"> = {
      gameId: p.gameId,
      athleteId: p.id,
      player: p.name,
      team: p.team,
      matchup: game.matchup,
      period,
      market,
      side,
      line,
      basis,
      alt,
      book: quote?.book ?? null,
      price: quote?.current ? quote.price : null,
      observedAt: quote?.observedAt ?? null,
      status: !quote ? "reference" : quote.current ? "current" : "stale",
      ...tally(v, side, line),
      ...(stat
        ? {
            href:
              "/nba/props/player?" +
              new URLSearchParams({
                game: p.gameId,
                athlete: p.id,
                stat,
                ...(period === "q1" ? { scope: "q1" } : {}),
              }),
          }
        : {}),
    };
    // The identity plus a fingerprint of what the member sees, so the PNG route rejects a sheet
    // whose price, capture time or record changed since it was shown.
    const { href: _href, ...shown } = row;
    rows.push({
      id: `${rowId(p.id, p.gameId, period, market, side, line, quote?.book ?? (alt ? "alt" : "ref"), basis)}|${fingerprint(JSON.stringify(shown))}`,
      ...row,
    });
  };
  if (lines === "main") {
    for (const q of data.quotes) {
      const p = players.get(`${q.athleteId}|${q.gameId}`);
      if (!p || !Number.isFinite(q.line) || q.line < 0) continue;
      quoted.add(`${p.id}|${q.market}`);
      push(p, "full", q.market, q.side, q.line, q, false);
    }
    for (const p of data.players)
      for (const period of ["full", "q1"] as const)
        for (const market of NBA_MARKETS[period]) {
          if (period === "full" && quoted.has(`${p.id}|${market}`)) continue;
          const v = [...values(p, market, period)].sort((a, b) => a - b);
          if (!v.length) continue;
          const line = v[Math.floor(v.length / 2)] + 0.5;
          for (const side of ["over", "under"] as const)
            push(p, period, market, side, line, null, false);
        }
  } else {
    for (const p of data.players)
      for (const period of ["full", "q1"] as const)
        for (const market of NBA_MARKETS[period]) {
          const v = values(p, market, period);
          if (!v.length) continue;
          const lo = Math.min(...v),
            hi = Math.max(...v);
          const rungs = RUNGS[period][market] ?? [];
          // Overs: rungs the player has reached at least once, plus the toughest one every game
          // cleared. Unders: the mirror image. Rungs far outside his range say nothing new.
          const floor = rungs.filter((x) => x <= lo).at(-1);
          const ceil = rungs.find((x) => x > hi);
          for (const x of rungs) {
            const line = x - 0.5;
            if ((x > lo && x <= hi) || x === floor)
              push(p, period, market, "over", line, null, true);
            if ((x > lo && x <= hi) || x === ceil)
              push(p, period, market, "under", line, null, true);
          }
        }
  }
  return rows;
}

/** A row re-scored at a line the member picked (the "any line" stepper). */
export function rescoreRow(
  data: NbaSheetData,
  row: CheatSheetRow,
  line: number,
): CheatSheetRow | null {
  const p = data.players.find(
    (x) => x.id === row.athleteId && x.gameId === row.gameId,
  );
  const game = data.games.find((g) => g.id === row.gameId);
  if (
    !p ||
    !game ||
    !row.basis ||
    !Number.isFinite(line) ||
    line < 0 ||
    line > 200
  )
    return null;
  const v = basisValues(
    p,
    row.market,
    row.period,
    row.basis,
    Date.parse(game.tipoff),
  );
  if (line === row.line) return row;
  // A sportsbook price belongs to its own line only, and every stored quote is full game.
  const quote =
    row.period !== "full"
      ? undefined
      : data.quotes.find(
          (q) =>
            q.athleteId === row.athleteId &&
            q.gameId === row.gameId &&
            q.market === row.market &&
            q.side === row.side &&
            q.line === line &&
            (!row.book || q.book === row.book),
        );
  return {
    ...row,
    line,
    alt: !quote,
    book: quote?.book ?? null,
    price: quote?.current ? quote.price : null,
    observedAt: quote?.observedAt ?? null,
    status: !quote ? "reference" : quote.current ? "current" : "stale",
    ...tally(v, row.side, line),
  };
}

/** The recorded values each row is scored on (most recent first), by row id, for the sheet image. */
export function nbaRowValues(
  data: NbaSheetData,
  rows: readonly CheatSheetRow[],
): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const r of rows) {
    const p = data.players.find((x) => x.id === r.athleteId && x.gameId === r.gameId);
    const game = data.games.find((g) => g.id === r.gameId);
    if (!p || !game || !r.basis) continue;
    out[r.id] = basisValues(p, r.market, r.period, r.basis, Date.parse(game.tipoff));
  }
  return out;
}

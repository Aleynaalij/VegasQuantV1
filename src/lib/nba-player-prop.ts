/**
 * Player prop page (members): one player, one stat, every recorded game against a line.
 * Pure functions over the slate nba-tonight loads. Recorded box scores and stored book quotes only:
 * nothing here is invented, and every percentage carries the games behind it.
 *
 * Book lines are collected for points and rebounds only. Other stats (assists, threes, combos) are
 * measured against a reference line the reader can move, labelled as such, with no price or edge.
 */
import {
  nameKey,
  restDays,
  type BookMarket,
  type BookQuote,
  type GameStat,
  type Market,
  type PlayerLine,
  type PropTrend,
} from "./nba-research-tab";
import { noVig } from "./nba-props";

export type StatKey =
  | "pts"
  | "reb"
  | "ast"
  | "tpm"
  | "pra"
  | "pr"
  | "pa"
  | "ra";
export const STATS: {
  key: StatKey;
  label: string;
  short: string;
  /** The book market collected for this stat, when there is one. */
  market: BookMarket | null;
}[] = [
  { key: "pts", label: "Points", short: "PTS", market: "player_points" },
  { key: "reb", label: "Rebounds", short: "REB", market: "player_rebounds" },
  { key: "ast", label: "Assists", short: "AST", market: "player_assists" },
  { key: "tpm", label: "Threes", short: "3PM", market: "player_threes" },
  {
    key: "pra",
    label: "Pts+Reb+Ast",
    short: "PRA",
    market: "player_points_rebounds_assists",
  },
  { key: "pr", label: "Pts+Reb", short: "P+R", market: null },
  { key: "pa", label: "Pts+Ast", short: "P+A", market: null },
  { key: "ra", label: "Reb+Ast", short: "R+A", market: null },
];
export const statInfo = (k: StatKey) => STATS.find((s) => s.key === k)!;
export const isStat = (v: string | null): v is StatKey =>
  STATS.some((s) => s.key === v);

/** The stat for one game; null when it was not recorded (3s on older box scores). */
export function statValue(g: GameStat, k: StatKey): number | null {
  switch (k) {
    case "pts":
      return g.pts;
    case "reb":
      return g.reb;
    case "ast":
      return g.ast;
    case "tpm":
      return g.tpm ?? null;
    case "pra":
      return g.pts + g.reb + g.ast;
    case "pr":
      return g.pts + g.reb;
    case "pa":
      return g.pts + g.ast;
    case "ra":
      return g.reb + g.ast;
  }
}

export type ChartGame = {
  game: string | null;
  at: string | null;
  opp: string | null;
  home: boolean | null;
  value: number;
  min: number;
  rest: number | null;
  over: boolean;
};

/** Every game with this stat recorded, newest first, marked over or under the line. */
export function chartGames(
  player: PlayerLine,
  k: StatKey,
  line: number,
): ChartGame[] {
  const out: ChartGame[] = [];
  player.games.forEach((g, i) => {
    const value = statValue(g, k);
    if (value == null) return;
    out.push({
      game: g.game ?? null,
      at: g.at ?? null,
      opp: g.opp ?? null,
      home: g.home ?? null,
      value,
      min: g.min,
      rest: restDays(player.games[i + 1]?.at, g.at),
      over: value > line,
    });
  });
  return out;
}

export type Window = "season" | "l5" | "l10" | "l20" | "h2h";
export const WINDOWS: { key: Window; label: string }[] = [
  { key: "season", label: "Season" },
  { key: "l5", label: "L5" },
  { key: "l10", label: "L10" },
  { key: "l20", label: "L20" },
  { key: "h2h", label: "vs Opp" },
];

/**
 * The games in a window, newest first. "vs Opp" matches tonight's opponent by abbreviation or
 * full name, whichever the box score recorded.
 */
export function windowGames(
  games: ChartGame[],
  w: Window,
  opponent: { abbr: string | null; name: string },
): ChartGame[] {
  switch (w) {
    case "season":
      return games;
    case "l5":
      return games.slice(0, 5);
    case "l10":
      return games.slice(0, 10);
    case "l20":
      return games.slice(0, 20);
    case "h2h": {
      const keys = new Set(
        [opponent.abbr, opponent.name].filter(Boolean).map((s) => nameKey(s!)),
      );
      return games.filter((g) => g.opp && keys.has(nameKey(g.opp)));
    }
  }
}

export type Rate = { hits: number; n: number; pct: number };
export function rateOf(games: ChartGame[]): Rate | null {
  if (!games.length) return null;
  const hits = games.filter((g) => g.over).length;
  return {
    hits,
    n: games.length,
    pct: Math.round((hits / games.length) * 100),
  };
}

/**
 * A starting line for a stat with no book line: the highest half point at or below his season
 * average (6.8 → 6.5, 6.3 → 5.5), at least 0.5. Null before any game.
 */
export function referenceLine(games: ChartGame[]): number | null {
  if (!games.length) return null;
  const avg = games.reduce((a, g) => a + g.value, 0) / games.length;
  return Math.max(0.5, Math.floor(avg - 0.5) + 0.5);
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const round1 = (n: number) => Math.round(n * 10) / 10;

export type TrendNote = {
  recentN: number;
  recentAvg: number;
  priorN: number;
  priorAvg: number;
  recentHits: number;
  /** Recent minus prior average, in the stat's units. */
  change: number;
};

/**
 * The last five games against everything before them. Null until there are five earlier games to
 * compare with, so a two-game "trend" never shows.
 */
export function trendNote(games: ChartGame[], recent = 5): TrendNote | null {
  if (games.length < recent + 5) return null;
  const r = games.slice(0, recent);
  const p = games.slice(recent);
  const recentAvg = round1(mean(r.map((g) => g.value)));
  const priorAvg = round1(mean(p.map((g) => g.value)));
  return {
    recentN: r.length,
    recentAvg,
    priorN: p.length,
    priorAvg,
    recentHits: r.filter((g) => g.over).length,
    change: round1(recentAvg - priorAvg),
  };
}

export type Consensus = {
  /** Average no-vig over chance across books quoting both sides at this line, in percent. */
  fair: number;
  books: number;
};

/** The market's view of the over at this exact line: no-vig per book, averaged. */
export function consensus(
  quotes: BookQuote<BookMarket>[],
  player: string,
  market: BookMarket,
  line: number,
): Consensus | null {
  const fairs = quotes
    .filter(
      (q) =>
        q.market === market &&
        q.line === line &&
        nameKey(q.player) === nameKey(player),
    )
    .map((q) => noVig(q.over, q.under))
    .filter((f): f is number => f != null);
  if (!fairs.length) return null;
  return { fair: Math.round(mean(fairs)), books: fairs.length };
}

/**
 * The line to open on for a market with no FanDuel trend row: FanDuel's quote when it has one,
 * else the line the most books quote (the lower one on a tie), from whichever book quotes it first
 * alphabetically. Null when no book quotes him in this market.
 */
export function mainQuote(
  quotes: BookQuote<BookMarket>[],
  player: string,
  market: BookMarket,
): BookQuote<BookMarket> | null {
  const mine = quotes
    .filter((q) => q.market === market && nameKey(q.player) === nameKey(player))
    .sort((a, b) => a.book.localeCompare(b.book) || a.line - b.line);
  if (!mine.length) return null;
  const fanduel = mine.find((q) => q.book === "FanDuel");
  if (fanduel) return fanduel;
  const counts = new Map<number, number>();
  for (const q of mine) counts.set(q.line, (counts.get(q.line) || 0) + 1);
  const line = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  return mine.find((q) => q.line === line)!;
}

/** Fewer games than this and a hit rate is labelled a small sample. */
export const SMALL_SAMPLE = 10;

export type EdgeRead = {
  /** Season hit rate minus the market's fair chance, in percentage points. */
  gap: number;
  rate: Rate;
  fair: Consensus;
  small: boolean;
};

/**
 * How his record at this line compares with what the market prices in. A comparison, not a pick:
 * a season backtest found hit rates alone did not beat the no-vig price, so the gap is shown with
 * its sample and never ranked as an edge.
 */
export function edgeRead(
  rate: Rate | null,
  fair: Consensus | null,
): EdgeRead | null {
  if (!rate || !fair) return null;
  return {
    gap: rate.pct - fair.fair,
    rate,
    fair,
    small: rate.n < SMALL_SAMPLE,
  };
}

export type Correlation = {
  teammate: string;
  athleteId: string;
  short: string;
  line: number;
  /** His teammate's record at that line in games where this player cleared his own line. */
  whenHit: Rate;
  /** The teammate's record at that line in every game they played together. */
  together: Rate;
  /** whenHit minus together, in percentage points. */
  lift: number;
};

/** Shared games where this player hit before a correlation is shown. */
export const MIN_SHARED_HITS = 5;

/**
 * "When his line hits": for each teammate with a book line tonight, how that teammate did in the
 * games this player cleared his line, against how the teammate did in all their shared games.
 * Same team, same game ids only. Largest change either way first.
 */
export function correlations(
  player: PlayerLine,
  k: StatKey,
  line: number,
  lines: PlayerLine[],
  trends: PropTrend[],
): Correlation[] {
  const mine = new Map<string, boolean>();
  for (const g of player.games) {
    if (!g.game || g.team !== player.team) continue;
    const v = statValue(g, k);
    if (v != null) mine.set(g.game, v > line);
  }
  const out: Correlation[] = [];
  for (const t of trends) {
    if (t.athlete_id === player.athlete_id || t.team !== player.team) continue;
    const mate = lines.find((l) => l.athlete_id === t.athlete_id);
    if (!mate) continue;
    const short = t.market === "player_points" ? "PTS" : "REB";
    const both = mate.games.filter(
      (g) => g.game && g.team === player.team && mine.has(g.game),
    );
    const over = (g: GameStat) =>
      (t.market === "player_points" ? g.pts : g.reb) > t.line;
    const hitGames = both.filter((g) => mine.get(g.game!));
    if (hitGames.length < MIN_SHARED_HITS) continue;
    const rate = (gs: GameStat[]): Rate => {
      const hits = gs.filter(over).length;
      return { hits, n: gs.length, pct: Math.round((hits / gs.length) * 100) };
    };
    const whenHit = rate(hitGames);
    const together = rate(both);
    out.push({
      teammate: mate.player,
      athleteId: mate.athlete_id,
      short,
      line: t.line,
      whenHit,
      together,
      lift: whenHit.pct - together.pct,
    });
  }
  return out.sort(
    (a, b) =>
      Math.abs(b.lift) - Math.abs(a.lift) ||
      a.teammate.localeCompare(b.teammate),
  );
}

/** Season average for the stat over the games where it was recorded. */
export function seasonAverage(games: ChartGame[]) {
  return games.length ? round1(mean(games.map((g) => g.value))) : null;
}

/** Full game, or the first quarter from recorded per-quarter lines (nba_player_periods). */
export type Scope = "game" | "q1";
export const SCOPES: { key: Scope; label: string }[] = [
  { key: "game", label: "Full game" },
  { key: "q1", label: "1st quarter" },
];
export const isScope = (v: string | null): v is Scope =>
  SCOPES.some((s) => s.key === v);

/** One recorded period of one game for one player. */
export type PeriodRow = {
  game_id: string;
  period: number;
  points: number;
  rebounds: number;
  assists: number;
};

/** Stats a scope can show: per-quarter 3s are not recorded, so 3PM is full game only. */
export const scopeStats = (scope: Scope) =>
  scope === "game" ? STATS : STATS.filter((s) => s.key !== "tpm");

/**
 * His line with each game's first-quarter points, rebounds and assists in place of the full game.
 * Games without a recorded first quarter are left out rather than counted as zero; 3s are unknown.
 * Minutes stay the full game's, so they are not shown as quarter minutes.
 */
export function firstQuarterLine(
  player: PlayerLine,
  rows: PeriodRow[],
): PlayerLine {
  const q1 = new Map(
    rows.filter((r) => r.period === 1).map((r) => [r.game_id, r]),
  );
  const games = player.games.flatMap((g) => {
    const r = g.game ? q1.get(g.game) : undefined;
    return r
      ? [{ ...g, pts: r.points, reb: r.rebounds, ast: r.assists, tpm: null }]
      : [];
  });
  return { ...player, games, gp: games.length };
}

/** The player page's stat for a book market (assists, threes and PRA included); null when none. */
export function statForMarket(market: string): StatKey | null {
  return STATS.find((s) => s.market === market)?.key ?? null;
}

/**
 * The athlete a Game Room price card names, matched by name key among this game's two teams only.
 * Null when no player or more than one player matches: the page never guesses an identity.
 */
export function athleteByName(
  lines: PlayerLine[],
  teams: readonly string[],
  name: string,
): string | null {
  const key = nameKey(name);
  const found = lines.filter(
    (l) => teams.includes(l.team) && nameKey(l.player) === key,
  );
  return found.length === 1 ? found[0].athlete_id : null;
}

/** A quote's observation time, and whether it is older than the 15 minutes the Game Room calls fresh. */
export function quoteAge(observedAt: string | null | undefined, now: number) {
  const at = observedAt ? Date.parse(observedAt) : NaN;
  if (!Number.isFinite(at)) return null;
  return { at, fresh: at <= now + 60000 && now - at <= 15 * 60000 };
}

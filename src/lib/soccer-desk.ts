import type { SportGame, SportMarket, SportPage } from "./sport-contract";
import {
  bestPrice,
  bookQuotes,
  playerKey,
  type BookQuote,
  type QuoteRow,
} from "./best-price";

/** Premier League desk: fixtures, results and FanDuel's three-way result and goals total. */
export type ThreeWay = {
  home: SportMarket;
  draw: SportMarket;
  away: SportMarket;
  /** Sportsbook-implied chances with the book's margin removed (sum to 1). */
  fair: { home: number; draw: number; away: number };
  observedAt: string;
  current: boolean;
};
export type GoalsTotal = {
  line: number;
  over: SportMarket;
  under: SportMarket;
  observedAt: string;
  current: boolean;
};
export type SoccerMatch = {
  game: SportGame;
  state: "upcoming" | "pending" | "delayed" | "live" | "final" | "off";
  result: ThreeWay | null;
  total: GoalsTotal | null;
};

const MAX_AGE = 3 * 60 * 60_000;
const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;

export const implied = (odds: number) =>
  odds > 0 ? 100 / (odds + 100) : -odds / (-odds + 100);

const usable = (row: SportMarket) =>
  Number.isInteger(row.odds) &&
  Math.abs(row.odds) >= 100 &&
  Number.isFinite(Date.parse(row.expires_at));

/** The newest snapshot of one market, or null when it is too old or from the future. */
function newest(rows: SportMarket[], now: number) {
  if (!rows.length) return null;
  const observed = Math.max(...rows.map((r) => Date.parse(r.observed_at)));
  if (!Number.isFinite(observed) || observed > now || now - observed > MAX_AGE)
    return null;
  return {
    observed,
    rows: rows.filter((r) => Date.parse(r.observed_at) === observed),
  };
}

/** All three outcomes from one snapshot, or nothing: an older side is never mixed in. */
export function threeWay(rows: SportMarket[], now: number): ThreeWay | null {
  const snap = newest(
    rows.filter((r) => r.market === "h2h"),
    now,
  );
  if (!snap) return null;
  const pick = (side: "home" | "draw" | "away") =>
    snap.rows.filter((r) => r.side === side);
  const [home, draw, away] = [pick("home"), pick("draw"), pick("away")];
  if (home.length !== 1 || draw.length !== 1 || away.length !== 1) return null;
  const set = [home[0], draw[0], away[0]];
  if (!set.every(usable)) return null;
  const raw = set.map((r) => implied(r.odds));
  const sum = raw.reduce((a, b) => a + b, 0);
  return {
    home: home[0],
    draw: draw[0],
    away: away[0],
    fair: { home: raw[0] / sum, draw: raw[1] / sum, away: raw[2] / sum },
    observedAt: new Date(snap.observed).toISOString(),
    current: set.every((r) => Date.parse(r.expires_at) > now),
  };
}

/**
 * The main goals line from the newest snapshot: an Over and an Under quoted together at one line.
 * With several lines, the one whose two prices are closest together (the book's balanced line).
 */
export function goalsTotal(
  rows: SportMarket[],
  now: number,
): GoalsTotal | null {
  const snap = newest(
    rows.filter((r) => r.market === "totals"),
    now,
  );
  if (!snap) return null;
  const lines = new Map<number, SportMarket[]>();
  for (const r of snap.rows)
    if (typeof r.line === "number" && Number.isFinite(r.line) && r.line > 0)
      lines.set(r.line, [...(lines.get(r.line) ?? []), r]);
  let best: GoalsTotal | null = null,
    gap = Infinity;
  for (const [line, list] of lines) {
    const over = list.filter((r) => r.direction === "Over");
    const under = list.filter((r) => r.direction === "Under");
    if (over.length !== 1 || under.length !== 1) continue;
    if (![over[0], under[0]].every(usable)) continue;
    const g = Math.abs(implied(over[0].odds) - implied(under[0].odds));
    if (g < gap || (g === gap && best && line < best.line)) {
      gap = g;
      best = {
        line,
        over: over[0],
        under: under[0],
        observedAt: new Date(snap.observed).toISOString(),
        current: [over[0], under[0]].every(
          (r) => Date.parse(r.expires_at) > now,
        ),
      };
    }
  }
  return best;
}

export function matchState(g: SportGame, now: number): SoccerMatch["state"] {
  if (/CANCEL|POSTPON|SUSPEND|ABANDON|FORFEIT/i.test(g.status)) return "off";
  if (g.completed || /FINAL|FULL_TIME/i.test(g.status)) return "final";
  if (/DELAY/i.test(g.status)) return "delayed";
  if (/^(STATUS_)?(IN_PROGRESS|IN PROGRESS|HALFTIME|END_PERIOD|LIVE|FIRST_HALF|SECOND_HALF|OVERTIME|EXTRA_TIME|SHOOTOUT)$/i.test(g.status)) return "live";
  if (!/^(STATUS_)?SCHEDULED$/i.test(g.status)) return "pending";
  return g.start_time_tbd || Date.parse(g.start_time) > now ? "upcoming" : "pending";
}

/** Every listed match in kickoff order; prices only for members and only before kickoff. */
export function soccerDesk(
  page: Pick<SportPage, "sport" | "access" | "games" | "markets">,
  now: number,
): SoccerMatch[] {
  if (page.sport !== "soccer" || !Number.isFinite(now)) return [];
  const byGame = new Map<string, SportMarket[]>();
  if (page.access === true)
    for (const r of page.markets)
      if (
        r.sport === "soccer" &&
        r.book === "FanDuel" &&
        r.period === "full_game" &&
        r.settlement === "regulation_90"
      )
        byGame.set(r.game_id, [...(byGame.get(r.game_id) ?? []), r]);
  return page.games
    .filter((g) => g.sport === "soccer" && SLUG.test(g.slug))
    .map((game) => {
      const state = matchState(game, now);
      const rows =
        state === "upcoming" && !game.start_time_tbd
          ? (byGame.get(game.id) ?? [])
          : [];
      return {
        game,
        state,
        result: threeWay(rows, now),
        total: goalsTotal(rows, now),
      };
    })
    .sort(
      (a, b) =>
        Date.parse(a.game.start_time) - Date.parse(b.game.start_time) ||
        a.game.slug.localeCompare(b.game.slug),
    );
}

/** Matches grouped by their kickoff date in New York time, for the matchweek list. */
export function byDay(matches: SoccerMatch[]) {
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "long",
    month: "short",
    day: "numeric",
  });
  const out: { day: string; matches: SoccerMatch[] }[] = [];
  for (const m of matches) {
    const d = day.format(new Date(m.game.start_time));
    const last = out[out.length - 1];
    if (last?.day === d) last.matches.push(m);
    else out.push({ day: d, matches: [m] });
  }
  return out;
}

/**
 * Player props (Mike, Dec 8). These are the other
 * books' quotes from sports_book_quotes: anytime goalscorer
 * and shots on target (BetRivers). Pulled twice per match (inside 24 hours and inside 3 hours of
 * kickoff), so a quote can be up to a day old; the time it was taken is always shown.
 */
export const PROPS_MAX_AGE = 24 * 60 * 60_000;
export const PROP_MARKETS = [
  "player_goal_scorer_anytime",
  "player_shots_on_target",
] as const;
export type PropRow = {
  player: string;
  /** Shots-on-target line (0.5 = 1+ shots); null for anytime scorer. */
  line: number | null;
  best: BookQuote;
  /** Every book quoting this exact selection, best first. */
  quotes: BookQuote[];
  /** Chance the best price implies (margin included). */
  implied: number;
};
export type MatchProps = {
  scorers: PropRow[];
  shots: PropRow[];
};

export function matchProps(
  rows: QuoteRow[],
  gameId: string,
  now: number,
): MatchProps {
  const mine = rows.filter(
    (r) =>
      r.game_id === gameId &&
      Date.parse(r.observed_at || "") <= now &&
      (PROP_MARKETS as readonly string[]).includes(r.payload?.market || ""),
  );
  const quotes = bookQuotes(mine, now, PROPS_MAX_AGE);
  // Display names: bookQuotes keys players by a folded name, so keep the first spelling seen.
  const names = new Map<string, string>();
  for (const r of mine)
    for (const o of r.payload?.outcomes || [])
      if (o?.description && !names.has(playerKey(o.description)))
        names.set(playerKey(o.description), o.description.trim());
  const scorers: PropRow[] = [],
    shots: PropRow[] = [];
  for (const [key] of quotes) {
    const [, market, player, side, point] = JSON.parse(key) as [
      string,
      string,
      string,
      string,
      number | null,
    ];
    const b = bestPrice(quotes, key, 1);
    if (!b || !player) continue;
    const row: PropRow = {
      player: names.get(player) || player,
      line: point,
      best: b.best,
      quotes: b.quotes,
      implied: implied(b.best.price),
    };
    if (market === "player_goal_scorer_anytime" && side === "yes" && point === null)
      scorers.push(row);
    else if (
      market === "player_shots_on_target" &&
      side === "over" &&
      typeof point === "number" &&
      point > 0 &&
      Number.isInteger(point * 2) &&
      !Number.isInteger(point)
    )
      shots.push(row);
  }
  const order = (a: PropRow, b: PropRow) =>
    b.implied - a.implied || a.player.localeCompare(b.player);
  return {
    scorers: scorers.sort(order),
    shots: shots.sort(order),
  };
}

/** Books that post Premier League player props. */
export const PROP_BOOKS = ["DraftKings", "BetMGM", "Caesars", "BetRivers", "Fanatics"] as const;

/**
 * When a match's player-prop prices are due: the feed pulls each match once inside 24 hours of
 * kickoff (sports-sync soccerPropsDue). Before then, "scheduled" with that time; inside the window
 * with nothing on file yet, "due" (expected on the next refresh).
 */
export function propsEta(startTime: string, now: number) {
  const at = Date.parse(startTime) - PROPS_MAX_AGE;
  return now < at ? { state: "scheduled" as const, at } : { state: "due" as const, at };
}

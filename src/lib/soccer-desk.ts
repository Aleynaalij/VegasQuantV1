import type { SportGame, SportMarket, SportPage } from "./sport-contract";
import {
  bestPrice,
  bookQuotes,
  playerKey,
  type BookQuote,
  type QuoteRow,
} from "./best-price";

/** Premier League desk: fixtures, results and FanDuel's three-way result and attributed goals totals. */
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
  book: "FanDuel" | (typeof TOTAL_BOOKS)[number];
  over: { odds: number };
  under: { odds: number };
  expiresAt: string;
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

const usable = (row: Pick<SportMarket, "odds" | "expires_at">) =>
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

export const TOTAL_BOOKS = ["BetMGM", "BetRivers", "DraftKings"] as const;
export const TOTAL_AGE = 30 * 60_000;
export type TotalSnapshot = {
  game_id: string;
  book: string;
  market: string;
  observed_at: string;
  payload: {
    market: string;
    book: string;
    outcomes: {
      name: string;
      price: number;
      point?: number;
      period?: string;
      settlement?: string;
      provider_updated_at?: string;
      expires_at?: string;
    }[];
  };
};

type Side = Pick<SportMarket, "line" | "odds" | "expires_at"> & { direction: string | null };

// One snapshot only. Among complete lines prefer the most balanced prices.
function balanced(book: GoalsTotal["book"], sides: Side[], updated: number, now: number, kickoff: number) {
  if (!(updated <= now && now < updated + TOTAL_AGE && now < kickoff)) return null;
  const lines = new Map<number, Side[]>();
  for (const r of sides)
    if (typeof r.line === "number" && Number.isInteger(r.line * 2) && r.line > 0)
      lines.set(r.line, [...(lines.get(r.line) ?? []), r]);
  let best: GoalsTotal | null = null;
  let gap = Infinity;
  for (const [line, list] of lines) {
    const over = list.find((r) => r.direction === "Over");
    const under = list.find((r) => r.direction === "Under");
    if (list.length !== 2 || !over || !under || over.expires_at !== under.expires_at) continue;
    if (!list.every((r) => usable(r) && Math.abs(r.odds) <= 100000)) continue;
    const expiry = Date.parse(over.expires_at);
    if (expiry <= now || expiry > Math.min(updated + TOTAL_AGE, kickoff)) continue;
    const g = Math.abs(implied(over.odds) - implied(under.odds));
    if (g < gap || (g === gap && best && line < best.line)) {
      gap = g;
      best = {
        book, line, over: { odds: over.odds }, under: { odds: under.odds },
        observedAt: new Date(updated).toISOString(),
        expiresAt: over.expires_at,
        current: true,
      };
    }
  }
  return best;
}

export function goalsTotal(rows: SportMarket[], now: number, kickoff = Infinity): GoalsTotal | null {
  const snap = newest(rows.filter((r) => r.market === "totals"), now);
  if (!snap || !snap.rows.every((r) => r.game_id === snap.rows[0].game_id &&
    r.sport === "soccer" && r.book === "FanDuel" && r.period === "full_game" &&
    r.settlement === "regulation_90")) return null;
  return balanced("FanDuel", snap.rows, snap.observed, now, kickoff);
}

function alternateTotal(rows: TotalSnapshot[], game: SportGame, now: number) {
  for (const book of TOTAL_BOOKS) {
    const candidates = rows.filter((r) => r.game_id === game.id && r.book === book && r.market === "totals");
    const capture = Math.max(...candidates.map((r) => Date.parse(r.observed_at)));
    const latest = candidates.filter((r) => Date.parse(r.observed_at) === capture);
    // Resolve withdrawals and ties before inspecting provider metadata or prices.
    if (latest.length !== 1 || capture > now) continue;
    const p = latest[0].payload;
    if (p?.book !== book || p.market !== "totals" || !Array.isArray(p.outcomes) || !p.outcomes.length) continue;
    const stamp = p.outcomes[0]?.provider_updated_at;
    if (typeof stamp !== "string" || !(Date.parse(stamp) <= capture)) continue;
    if (!p.outcomes.every((o) => o?.period === "full_game" && o.settlement === "regulation_90" &&
      o.provider_updated_at === stamp && typeof o.expires_at === "string")) continue;
    const pair = balanced(book, p.outcomes.map((o) => ({
      direction: o.name, line: o.point ?? null, odds: o.price, expires_at: o.expires_at!,
    })), Date.parse(stamp), now, Date.parse(game.start_time));
    if (pair) return pair;
  }
  return null;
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
  totals: TotalSnapshot[] = [],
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
        total: page.access === true && state === "upcoming" && !game.start_time_tbd
          ? goalsTotal(rows, now, Date.parse(game.start_time)) ?? alternateTotal(totals, game, now)
          : null,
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

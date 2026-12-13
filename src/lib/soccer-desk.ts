import type { SportGame, SportMarket, SportPage } from "./sport-contract";
import type { LiveGame } from "./live-scores";
import {
  bestPrice,
  bookQuotes,
  playerKey,
  selectionKey,
  type BookQuote,
  type QuoteRow,
} from "./best-price";

/**
 * Premier League desk: fixtures, results and the match lines (three-way result and goals total).
 * Match lines (Mike, Dec 12) are the best price per outcome across every book on file: FanDuel's
 * sports_markets snapshot competes as one more book beside sports_book_quotes. FanDuel's rows
 * expire 30 minutes after each refresh and soccer lines refresh as rarely as every 8 hours between
 * matchdays, so a quote up to LINES_MAX_AGE old is shown, always with the time it was taken.
 */
export type ThreeWay = {
  home: BookQuote;
  draw: BookQuote;
  away: BookQuote;
  /** Book consensus: each complete book's chances with its margin removed, averaged (sum to 1). */
  fair: { home: number; draw: number; away: number };
  /** Books quoting the result. */
  books: number;
  /** The oldest of the three prices shown. */
  observedAt: string;
};
export type GoalsTotal = {
  line: number;
  over: BookQuote;
  under: BookQuote;
  books: number;
  observedAt: string;
};
export type SoccerMatch = {
  game: SportGame;
  state: "upcoming" | "pending" | "delayed" | "live" | "final" | "off";
  result: ThreeWay | null;
  total: GoalsTotal | null;
};

export const LINES_MAX_AGE = 12 * 60 * 60_000;
export const LINE_MARKETS = ["h2h", "totals"] as const;
const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;

export const implied = (odds: number) =>
  odds > 0 ? 100 / (odds + 100) : -odds / (-odds + 100);

/** FanDuel's 90-minute match snapshots in the book-quote shape, so they compete with the other books. */
export function fanduelRows(markets: SportMarket[]): QuoteRow[] {
  const snaps = new Map<string, QuoteRow>();
  for (const r of markets) {
    if (
      r.sport !== "soccer" ||
      r.book !== "FanDuel" ||
      r.period !== "full_game" ||
      r.settlement !== "regulation_90" ||
      (r.market !== "h2h" && r.market !== "totals")
    )
      continue;
    const name = r.market === "h2h" ? r.side : r.direction;
    if (!name) continue;
    const key = JSON.stringify([r.game_id, r.market, r.observed_at]);
    const snap = snaps.get(key) ?? {
      game_id: r.game_id,
      observed_at: r.observed_at,
      payload: { book: "FanDuel", market: r.market, outcomes: [] },
    };
    snap.payload!.outcomes!.push(
      r.market === "h2h"
        ? { name, price: r.odds }
        : { name, point: r.line ?? undefined, price: r.odds },
    );
    snaps.set(key, snap);
  }
  return [...snaps.values()];
}

const oldest = (list: BookQuote[]) =>
  list.reduce((a, b) => (Date.parse(b.observedAt) < Date.parse(a.observedAt) ? b : a))
    .observedAt;

/**
 * One match's result and goals line from book quotes (h2h and totals rows; FanDuel via fanduelRows).
 * Each book counts with its newest snapshot only. The goals line is the half-goal line the most
 * books quote both ways; ties go to the more balanced pair, then the lower line.
 */
export function matchLines(rows: QuoteRow[], gameId: string, now: number) {
  const mine = rows.filter(
    (r) =>
      r.game_id === gameId &&
      (LINE_MARKETS as readonly string[]).includes(r.payload?.market || ""),
  );
  const q = bookQuotes(mine, now, LINES_MAX_AGE);
  const key = (market: string, side: string, point: number | null) =>
    selectionKey(gameId, market, "", side, point);
  let result: ThreeWay | null = null;
  const sides = ["home", "draw", "away"] as const;
  const [home, draw, away] = sides.map((s) => bestPrice(q, key("h2h", s, null), 1));
  if (home && draw && away) {
    const per = sides.map((s) => q.get(key("h2h", s, null))!);
    const complete = [...per[0].keys()].filter((b) => per[1].has(b) && per[2].has(b));
    if (complete.length) {
      const fair = [0, 0, 0];
      for (const b of complete) {
        const raw = per.map((m) => implied(m.get(b)!.price));
        const sum = raw.reduce((a, c) => a + c, 0);
        raw.forEach((p, i) => (fair[i] += p / sum / complete.length));
      }
      result = {
        home: home.best,
        draw: draw.best,
        away: away.best,
        fair: { home: fair[0], draw: fair[1], away: fair[2] },
        books: new Set(per.flatMap((m) => [...m.keys()])).size,
        observedAt: oldest([home.best, draw.best, away.best]),
      };
    }
  }
  const lines = new Set<number>();
  for (const k of q.keys()) {
    const [, market, , , point] = JSON.parse(k) as [string, string, string, string, number | null];
    if (
      market === "totals" &&
      typeof point === "number" &&
      point > 0 &&
      Number.isInteger(point * 2) &&
      !Number.isInteger(point)
    )
      lines.add(point);
  }
  let total: GoalsTotal | null = null,
    rank: [number, number] = [0, Infinity];
  for (const line of [...lines].sort((a, b) => a - b)) {
    const o = q.get(key("totals", "over", line)),
      u = q.get(key("totals", "under", line));
    const over = bestPrice(q, key("totals", "over", line), 1),
      under = bestPrice(q, key("totals", "under", line), 1);
    if (!o || !u || !over || !under) continue;
    const both = [...o.keys()].filter((b) => u.has(b)).length;
    if (!both) continue;
    const gap = Math.abs(implied(over.best.price) - implied(under.best.price));
    if (both > rank[0] || (both === rank[0] && gap < rank[1])) {
      rank = [both, gap];
      total = {
        line,
        over: over.best,
        under: under.best,
        books: new Set([...o.keys(), ...u.keys()]).size,
        observedAt: oldest([over.best, under.best]),
      };
    }
  }
  return { result, total };
}

/**
 * Every book's newest match-result price for one match, best price first per outcome: the
 * desk's book comparison. Same freshness rule as the match lines; nothing is shown without a price.
 */
export function bookComparison(rows: QuoteRow[], gameId: string, now: number) {
  const mine = rows.filter(
    (r) => r.game_id === gameId && r.payload?.market === "h2h",
  );
  const q = bookQuotes(mine, now, LINES_MAX_AGE);
  const side = (s: "home" | "draw" | "away") =>
    [...(q.get(selectionKey(gameId, "h2h", "", s, null))?.values() ?? [])].sort(
      (a, b) => b.price - a.price || a.book.localeCompare(b.book),
    );
  return { home: side("home"), draw: side("draw"), away: side("away") };
}

/** A chance as American odds with no margin ("fair" price), e.g. 0.455 → +120. */
export function fairOdds(p: number): number | null {
  if (!(p > 0 && p < 1)) return null;
  return p >= 0.5
    ? -Math.round((100 * p) / (1 - p))
    : Math.round((100 * (1 - p)) / p);
}

export function matchState(g: SportGame, now: number): SoccerMatch["state"] {
  if (/CANCEL|POSTPON|SUSPEND|ABANDON|FORFEIT/i.test(g.status)) return "off";
  if (g.completed || /FINAL|FULL_TIME/i.test(g.status)) return "final";
  if (/DELAY/i.test(g.status)) return "delayed";
  if (/^(STATUS_)?(IN_PROGRESS|IN PROGRESS|HALFTIME|END_PERIOD|LIVE|FIRST_HALF|SECOND_HALF|OVERTIME|EXTRA_TIME|SHOOTOUT)$/i.test(g.status)) return "live";
  if (!/^(STATUS_)?SCHEDULED$/i.test(g.status)) return "pending";
  return g.start_time_tbd || Date.parse(g.start_time) > now ? "upcoming" : "pending";
}

/**
 * Every listed match in kickoff order; prices only for members and only before kickoff. `lines` are
 * the other books' h2h and totals quotes (sports_book_quotes); FanDuel's come from the page.
 */
export function soccerDesk(
  page: Pick<SportPage, "sport" | "access" | "games" | "markets">,
  now: number,
  lines: QuoteRow[] = [],
): SoccerMatch[] {
  if (page.sport !== "soccer" || !Number.isFinite(now)) return [];
  const rows = page.access === true ? [...fanduelRows(page.markets), ...lines] : [];
  return page.games
    .filter((g) => g.sport === "soccer" && SLUG.test(g.slug))
    .map((game) => {
      const state = matchState(game, now);
      const priced = state === "upcoming" && !game.start_time_tbd;
      const { result, total } = priced
        ? matchLines(rows, game.id, now)
        : { result: null, total: null };
      return { game, state, result, total };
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
 * plus shots on target and optional assists. Pulled twice per match (inside 24 hours and inside 3 hours of
 * kickoff), so a quote can be up to a day old; the time it was taken is always shown.
 */
export const PROPS_MAX_AGE = 24 * 60 * 60_000;
export const PROP_MARKETS = [
  "player_goal_scorer_anytime",
  "player_shots_on_target",
  "player_assists",
  "goal_or_assist",
] as const;
export type PropRow = {
  player: string;
  /** Shots-on-target or assists line (0.5 = 1+ shots); null for anytime scorer. */
  line: number | null;
  best: BookQuote;
  /** Every book quoting this exact selection, best first. */
  quotes: BookQuote[];
  /** Chance the best price implies (margin included). */
  implied: number;
};
export type MatchProps = {
  scorers: PropRow[];
  combined: PropRow[];
  assists: PropRow[];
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
    combined: PropRow[] = [],
    assists: PropRow[] = [],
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
    else if (market === "goal_or_assist" && side === "yes" && point === null)
      combined.push(row);
    else if (
      (market === "player_shots_on_target" || market === "player_assists") &&
      side === "over" &&
      typeof point === "number" &&
      point > 0 &&
      Number.isInteger(point * 2) &&
      !Number.isInteger(point)
    )
      (market === "player_assists" ? assists : shots).push(row);
  }
  const order = (a: PropRow, b: PropRow) =>
    b.implied - a.implied || a.player.localeCompare(b.player);
  return {
    scorers: scorers.sort(order),
    combined: combined.sort(order),
    assists: assists.sort(order),
    shots: shots.sort(order),
  };
}

/** Books that post Premier League player props. */
export const PROP_BOOKS = ["FanDuel", "DraftKings", "BetMGM", "Caesars", "BetRivers", "Fanatics"] as const;

/**
 * When a match's player-prop prices are due: the feed pulls each match once inside 24 hours of
 * kickoff (sports-sync soccerPropsDue). Before then, "scheduled" with that time; inside the window
 * with nothing on file yet, "due" (expected on the next refresh).
 */
export function propsEta(startTime: string, now: number) {
  const at = Date.parse(startTime) - PROPS_MAX_AGE;
  return now < at ? { state: "scheduled" as const, at } : { state: "due" as const, at };
}

/** A match as the live board sees it: its score and clock once it kicks off. */
export type Featured = SoccerMatch & { live?: LiveGame };

/**
 * Upcoming and live matches with a confirmed kickoff, soonest first: the strip's choices. The live
 * board's scores win over the page's slower game state: a match ESPN calls final leaves the strip,
 * and one it calls in progress is live with its score.
 */
export function featuredMatches(
  matches: SoccerMatch[],
  scores?: LiveGame[] | null,
): Featured[] {
  return matches.flatMap((m): Featured[] => {
    if (m.game.start_time_tbd) return [];
    const live = scores?.find((s) => s.id === m.game.provider_id);
    if (live?.state === "post") return [];
    if (live?.state === "in") return [{ ...m, state: "live", live }];
    return m.state === "upcoming" || m.state === "live" ? [m] : [];
  });
}

/** The research is pre-match, so the desk opens on the next match to kick off; live ones are a tap away. */
export function defaultMatch(choices: Featured[]) {
  return choices.find((c) => c.state === "upcoming") ?? choices[0];
}

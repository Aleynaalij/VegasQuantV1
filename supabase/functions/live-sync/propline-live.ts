/**
 * PropLine in-play odds -> live_quotes rows for the live board. Only games ESPN shows in progress
 * are read, only events PropLine itself marks live, and only each book's main full-game spread,
 * total and moneyline, freshly updated. A PropLine event is tied to an ESPN game only when both
 * teams match one live game and nothing else; otherwise it is skipped, never guessed.
 */
import {
  observeQuota,
  PropLineLimited,
  retryAfterMs,
} from "./propline-gate.ts";

export type BoardSport =
  | "nfl"
  | "nba"
  | "nhl"
  | "ncaab"
  | "soccer"
  | "ufc"
  | "boxing";
/** Boxing has no ESPN feed: boxing-sync reads its bouts from PropLine itself. */
export const ESPN_PATHS: Record<Exclude<BoardSport, "boxing">, string> = {
  nfl: "football/nfl",
  nba: "basketball/nba",
  nhl: "hockey/nhl",
  ncaab: "basketball/mens-college-basketball",
  soccer: "soccer/eng.1",
  ufc: "mma/ufc",
};
export const PROPLINE_KEYS: Record<BoardSport, string> = {
  nfl: "americanfootball_nfl",
  nba: "basketball_nba",
  nhl: "icehockey_nhl",
  ncaab: "basketball_ncaab",
  soccer: "soccer_epl",
  ufc: "mma_ufc",
  boxing: "boxing",
};
const isFight = (sport: BoardSport) => sport === "ufc" || sport === "boxing";
export const BOOKS: Record<string, string> = {
  draftkings: "DraftKings",
  fanduel: "FanDuel",
  betmgm: "BetMGM",
  williamhill_us: "Caesars",
  caesars: "Caesars",
  betrivers: "BetRivers",
  fanatics: "Fanatics",
  espnbet: "ESPN BET",
  bet365: "bet365",
  bet365_us: "bet365",
  hardrockbet: "Hard Rock Bet",
  hardrock: "Hard Rock Bet",
};
export const LIVE_MARKETS = ["h2h", "spreads", "totals"] as const;
/**
 * What each sport asks PropLine for. A fight (UFC or boxing) has no spread; its total is rounds (total_rounds),
 * stored as the totals market.
 */
export const marketsFor = (sport: BoardSport) =>
  isFight(sport) ? ["h2h", "total_rounds"] : [...LIVE_MARKETS];
const marketOf = (key: unknown, sport: BoardSport) =>
  isFight(sport)
    ? key === "h2h"
      ? "h2h"
      : key === "total_rounds"
        ? "totals"
        : null
    : (LIVE_MARKETS.find((k) => k === key) ?? null);
/** A quote last updated longer ago than this is not stored as live. */
export const MAX_AGE = 3 * 60000;

type Row = Record<string, unknown>;
const rows = (v: unknown): Row[] =>
  Array.isArray(v)
    ? (v.filter(
        (x) => x && typeof x === "object" && !Array.isArray(x),
      ) as Row[])
    : [];
const str = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim() : null;
const time = (v: unknown) =>
  typeof v === "string" && /(Z|[+-]\d\d:?\d\d)$/.test(v) ? Date.parse(v) : NaN;
export const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "");

export type EspnLive = {
  id: string;
  start: number;
  home: { id: string | null; name: string };
  away: { id: string | null; name: string };
};

/** ESPN games in progress, with team ids and names for matching. */
export function espnLive(body: unknown): EspnLive[] {
  return rows((body as Row)?.events).flatMap((e) => {
    const c = rows(e.competitions)[0];
    const state = ((e.status as Row)?.type as Row)?.state;
    const id = str(e.id);
    if (!c || state !== "in" || !id || !/^\d{1,15}$/.test(id)) return [];
    const side = (h: string) => {
      const t = rows(c.competitors).find((x) => x.homeAway === h);
      const team = (t?.team ?? {}) as Row;
      const name = str(team.displayName);
      const tid = str(team.id);
      return name
        ? { id: tid && /^\d{1,12}$/.test(tid) ? tid : null, name }
        : null;
    };
    const home = side("home");
    const away = side("away");
    const start = time(str(c.date) ?? str(e.date) ?? "");
    return home && away && Number.isFinite(start)
      ? [{ id, start, home, away }]
      : [];
  });
}

/**
 * UFC bouts in progress from ESPN's MMA scoreboard. A bout has no home team: the fighter ESPN
 * lists first (order 1, shown on top on our card) is stored as "away", the other as "home".
 */
export function ufcLive(body: unknown): EspnLive[] {
  return rows((body as Row)?.events).flatMap((e) =>
    rows(e.competitions).flatMap((c) => {
      const state = ((c.status as Row)?.type as Row)?.state;
      const id = str(c.id);
      const cs = rows(c.competitors);
      if (state !== "in" || !id || !/^\d{1,15}$/.test(id) || cs.length !== 2)
        return [];
      const [first, second] = [...cs]
        .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0))
        .map((x) => {
          const name = str((x.athlete as Row)?.displayName);
          const fid = str(x.id);
          return name
            ? { id: fid && /^\d{1,12}$/.test(fid) ? fid : null, name }
            : null;
        });
      const start = time(str(c.date) ?? str(e.date) ?? "");
      return first && second && Number.isFinite(start)
        ? [{ id, start, away: first, home: second }]
        : [];
    }),
  );
}

/** Which ESPN side a PropLine team is: by ESPN team id when PropLine gives one, else by name. */
function sideOf(
  name: string | null,
  teamId: string | null,
  g: EspnLive,
): "home" | "away" | null {
  const id = teamId?.match(/^espn\.[a-z_]+:(\d{1,12})$/)?.[1] ?? null;
  const hits = (["home", "away"] as const).filter(
    (s) =>
      (id !== null && g[s].id === id) ||
      (name !== null && fold(name) === fold(g[s].name)),
  );
  return hits.length === 1 ? hits[0] : null;
}

export type LiveSnapshot = {
  game_id: string;
  book: string;
  market: (typeof LIVE_MARKETS)[number];
  suspended: boolean;
  observed_at: string;
  outcomes: { side: string; point: number | null; price: number }[];
};

const price = (v: unknown) =>
  typeof v === "number" &&
  Number.isInteger(v) &&
  Math.abs(v) >= 100 &&
  Math.abs(v) <= 100000
    ? v
    : null;
const point = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 500 ? v : null;

export function liveSnapshots(
  data: unknown,
  games: EspnLive[],
  now: number,
  sport: BoardSport = "nba",
): LiveSnapshot[] {
  const soccer = sport === "soccer";
  // PropLine may stamp a fight with the card's start rather than the bout's; a card runs hours.
  const window = (isFight(sport) ? 12 : 3) * 3600000;
  if (!Array.isArray(data) || rows(data).length !== data.length)
    throw Error("Invalid PropLine response");
  const out: LiveSnapshot[] = [];
  const taken = new Map<string, number>();
  for (const e of rows(data)) {
    if (e.live !== true || e.is_outright === true) continue;
    const at = time(e.commence_time);
    const homeName = str(e.home_team);
    const awayName = str(e.away_team);
    const matches = games.flatMap((g) => {
      if (!Number.isFinite(at) || Math.abs(at - g.start) > window) return [];
      const h = sideOf(homeName, str(e.home_team_id), g);
      const a = sideOf(awayName, str(e.away_team_id), g);
      return h && a && h !== a ? [{ g, h, a }] : [];
    });
    if (matches.length !== 1) continue;
    const { g, h, a } = matches[0];
    // Two PropLine events for one game: keep neither.
    if (taken.has(g.id)) {
      for (let i = out.length - 1; i >= 0; i--)
        if (out[i].game_id === g.id) out.splice(i, 1);
      continue;
    }
    taken.set(g.id, 1);
    const team = (n: string | null) =>
      n && homeName && fold(n) === fold(homeName)
        ? h
        : n && awayName && fold(n) === fold(awayName)
          ? a
          : null;
    for (const bk of rows(e.bookmakers)) {
      const book = BOOKS[str(bk.key) ?? ""];
      if (!book) continue;
      const seen = new Set<string>();
      for (const m of rows(bk.markets)) {
        const market = marketOf(m.key, sport);
        if (!market || seen.has(market)) continue;
        if (
          m.period != null &&
          !/^(full|game|match|ft|fight)$/i.test(String(m.period))
        )
          continue;
        if (m.line_type != null && m.line_type !== "main") continue;
        const updated = time(m.last_update);
        if (
          !Number.isFinite(updated) ||
          updated > now + 60000 ||
          now - updated > MAX_AGE
        )
          continue;
        const observed_at = new Date(Math.min(now, updated)).toISOString();
        // A book that has suspended the market, or any one side of it, is not taking that bet:
        // store a suspension so its last open price stops counting as live.
        if (
          m.suspended_at != null ||
          rows(m.outcomes).some((o) => o.suspended_at != null)
        ) {
          seen.add(market);
          out.push({
            game_id: g.id,
            book,
            market,
            suspended: true,
            observed_at,
            outcomes: [],
          });
          continue;
        }
        type Out = LiveSnapshot["outcomes"][number];
        const outcomes = rows(m.outcomes).flatMap((o): Out[] => {
          const p = price(o.price);
          const name = str(o.name);
          if (p === null || !name) return [];
          if (market === "totals") {
            const side = /^over$/i.test(name)
              ? "over"
              : /^under$/i.test(name)
                ? "under"
                : null;
            const pt = point(o.point);
            return side && pt !== null ? [{ side, point: pt, price: p }] : [];
          }
          const side =
            /^draw$/i.test(name) && soccer && market === "h2h"
              ? "draw"
              : team(name);
          if (!side) return [];
          if (market === "spreads") {
            const pt = point(o.point);
            return pt !== null ? [{ side, point: pt, price: p }] : [];
          }
          return [{ side, point: null, price: p }];
        });
        const sides = outcomes
          .map((o) => o.side)
          .sort()
          .join();
        const want =
          market === "totals"
            ? "over,under"
            : market === "h2h" && soccer
              ? "away,draw,home"
              : "away,home";
        if (sides !== want) continue;
        // A spread's two sides hang on the same line from opposite ends.
        if (
          market === "spreads" &&
          outcomes[0].point !== -(outcomes[1].point as number)
        )
          continue;
        if (market === "totals" && outcomes[0].point !== outcomes[1].point)
          continue;
        seen.add(market);
        out.push({
          game_id: g.id,
          book,
          market,
          suspended: false,
          observed_at,
          outcomes,
        });
      }
    }
  }
  return out;
}

export async function readPropLine(
  path: string,
  key: string,
  request = fetch,
): Promise<unknown> {
  if (!key.trim()) throw Error("PropLine secret missing");
  // Only the numeric HTTP status leaves this function: never a body, header or the key.
  let status = 0;
  let retryAfter: number | null = null;
  try {
    const r = await request(`https://api.prop-line.com/v1/${path}`, {
      headers: { "X-API-Key": key, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    observeQuota(r.headers);
    if (!r.ok) {
      status = r.status;
      // Only the parsed wait is kept from a refusal: a number, never header text.
      if (status === 429)
        retryAfter = retryAfterMs(r.headers.get("retry-after"), Date.now());
    } else return await r.json();
  } catch {
    // Never forward a response body, request or upstream exception into logs.
    throw Error("PropLine request failed");
  }
  if (status === 429) throw new PropLineLimited(retryAfter);
  throw Error(`PropLine request failed (HTTP ${status})`);
}

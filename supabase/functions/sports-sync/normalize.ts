import type {
  FeedSport as NewSport,
  SportGame,
  SportMarket,
  SportSource,
  SportTeam,
} from "../../../src/lib/sport-contract.ts";
export const paths = {
  nhl: "hockey/nhl",
  ncaab: "basketball/mens-college-basketball",
  soccer: "soccer/eng.1",
} as const;
export const oddsKeys = {
  nhl: "icehockey_nhl",
  ncaab: "basketball_ncaab",
  soccer: "soccer_epl",
} as const;
export const allowedMarkets = {
  nhl: [
    "h2h",
    "totals",
    "player_points",
    "player_goals",
    "player_goal_scorer_anytime",
  ],
  ncaab: ["h2h", "spreads", "totals"],
  soccer: ["h2h", "totals", "player_goal_scorer_anytime", "player_shots_on_target"],
} as const;
export const sha256 = async (s: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
  )
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
const obj = (v: unknown): Record<string, any> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, any>)
    : {};
const array = (v: unknown): Record<string, any>[] =>
  Array.isArray(v) ? v.map(obj) : [];
const meta = (s: SportSource): SportSource => ({
  url: s.url,
  sha256: s.sha256,
  retrieved_at: s.retrieved_at,
});
const integer = (v: unknown) =>
  v !== null && v !== undefined && /^\d+$/.test(String(v)) ? Number(v) : null;
const iso = (v: unknown) =>
  typeof v === "string" && Number.isFinite(Date.parse(v))
    ? new Date(v).toISOString()
    : null;
const team = (v: Record<string, any>, sport: NewSport): SportTeam | null =>
  /^\d+$/.test(String(v.id)) && v.displayName
    ? {
        id: `${sport}:espn:${v.id}`,
        provider_id: String(v.id),
        name: v.displayName,
        short_name: v.shortDisplayName || v.displayName,
        abbreviation: v.abbreviation || v.shortDisplayName || v.displayName,
      }
    : null;
/** Probe completeness before storing: ESPN reports pagination via leagues/eventsCount on some feeds. */
export function scoreboardGames(
  data: unknown,
  sport: NewSport,
  source: SportSource,
): Omit<SportGame, "id">[] {
  const d = obj(data);
  const events = array(d.events);
  if (events.length >= 1000) throw Error("Schedule pagination limit reached");
  return events.flatMap((e) => {
    const c = array(e.competitions)[0],
      s = obj(e.season);
    // ESPN soccer season types are league ids (e.g. 14308), not 2/3 regular/post season.
    const seasonOk =
      sport === "soccer" ? Number.isInteger(s.type) : [2, 3].includes(s.type);
    if (!c || !seasonOk || !/^\d+$/.test(String(e.id))) return [];
    const away = team(
        obj(array(c.competitors).find((t) => t.homeAway === "away")?.team),
        sport,
      ),
      home = team(
        obj(array(c.competitors).find((t) => t.homeAway === "home")?.team),
        sport,
      );
    const start = iso(c.date || e.date),
      status = obj(obj(c.status).type);
    if (
      !away ||
      !home ||
      away.id === home.id ||
      !start ||
      !Number.isInteger(s.year)
    )
      return [];
    const score = (side: string) =>
      status.state === "pre"
        ? null
        : integer(array(c.competitors).find((t) => t.homeAway === side)?.score);
    return [
      {
        sport,
        provider_id: String(e.id),
        slug: `${away.abbreviation}-${home.abbreviation}-${e.id}`
          .toLowerCase()
          .replace(/[^a-z0-9-]/g, ""),
        away,
        home,
        start_time: start,
        start_time_tbd: c.timeValid === false,
        season: s.year,
        season_type: s.type,
        venue: c.venue?.fullName || null,
        neutral_site: typeof c.neutralSite === "boolean" ? c.neutralSite : null,
        status: status.name || "UNKNOWN",
        completed: status.completed === true,
        away_score: score("away"),
        home_score: score("home"),
        source: meta(source),
        updated_at: source.retrieved_at,
      },
    ];
  });
}
const key = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
/** Soccer books write "Brighton and Hove Albion" where ESPN writes "Brighton & Hove Albion". */
const loose = (s: string) => key(s.replace(/&|\band\b/gi, " "));
const sameName = (a: string, b: string, sport: string) =>
  key(a) === key(b) || (sport === "soccer" && loose(a) === loose(b));
/** Match names to the SAME pair and start, never fuzzy text. Short/team abbreviations are aliases. */
export function gameForEvent(e: any, games: SportGame[]) {
  const matches = (t: SportGame["home"], name: string, sport: string) =>
    [t.name, t.short_name].some((n) => sameName(n, name || "", sport));
  const candidates = games.filter((g) => {
    const same =
      matches(g.home, e.home_team, g.sport) &&
      matches(g.away, e.away_team, g.sport);
    const neutralSwap =
      g.neutral_site === true &&
      matches(g.home, e.away_team, g.sport) &&
      matches(g.away, e.home_team, g.sport);
    return (
      (same || neutralSwap) &&
      Math.abs(Date.parse(g.start_time) - Date.parse(e.commence_time)) <=
        15 * 60000
    );
  });
  return candidates.length === 1 ? candidates[0] : null;
}
/** The Odds API keys for the books we compare; FanDuel stays the book selections are priced at. */
export const BOOK_NAMES = {
  fanduel: "FanDuel",
  draftkings: "DraftKings",
  betmgm: "BetMGM",
  williamhill_us: "Caesars",
  betrivers: "BetRivers",
  fanatics: "Fanatics",
} as const;
export type BookKey = keyof typeof BOOK_NAMES;
/** One request covers all six books: up to ten bookmakers cost the same as one region. */
export const BOOKMAKERS = Object.keys(BOOK_NAMES).join(",");
export function normalizeMarkets(
  events: unknown,
  sport: NewSport,
  games: SportGame[],
  source: SportSource,
  now = Date.now(),
  bookKey: BookKey = "fanduel",
): Omit<SportMarket, "id">[] {
  const out: Omit<SportMarket, "id">[] = [];
  const seenTotals = new Set<string>();
  const ambiguousTotals = new Set<string>();
  for (const e of array(Array.isArray(events) ? events : [events])) {
    if (e.sport_key !== oddsKeys[sport]) continue;
    const g = gameForEvent(e, games);
    if (
      !g ||
      Date.parse(g.start_time) <= now ||
      g.start_time_tbd ||
      g.completed
    )
      continue;
    for (const b of array(e.bookmakers).filter((b) => b.key === bookKey))
      for (const m of array(b.markets)) {
        if (!(allowedMarkets[sport] as readonly string[]).includes(m.key))
          continue;
        const goals = sport === "soccer" && m.key === "totals";
        if (goals) {
          // Never assemble sides across duplicate events, books or markets.
          if (seenTotals.has(g.id)) ambiguousTotals.add(g.id);
          seenTotals.add(g.id);
        }
        const at = iso(goals ? m.last_update : m.last_update || b.last_update);
        if (!at || Date.parse(at) > now || now - Date.parse(at) > 30 * 60000)
          continue;
        // A three-way market is not the requested overtime-inclusive NHL moneyline. Soccer's match
        // result is exactly three-way: home, draw, away.
        const outcomes = array(m.outcomes);
        if (
          m.key === "h2h" &&
          (sport === "soccer"
            ? outcomes.length !== 3 ||
              outcomes.filter((o) => o.name === "Draw").length !== 1
            : outcomes.length !== 2 || outcomes.some((o) => o.name === "Draw"))
        )
          continue;
        for (const o of array(m.outcomes)) {
          if (
            !Number.isInteger(o.price) ||
            Math.abs(o.price) < 100 ||
            Math.abs(o.price) > 100000
          )
            continue;
          const isPlayer = m.key.startsWith("player_"),
            side = sport === "soccer" && m.key === "h2h" && o.name === "Draw"
              ? "draw"
              : [g.home.name, g.home.short_name].some(
              (n) => sameName(n, o.name || "", sport),
            )
              ? "home"
              : [g.away.name, g.away.short_name].some(
                    (n) => sameName(n, o.name || "", sport),
                  )
                ? "away"
                : null;
          const dir = ["Over", "Under", "Yes"].includes(o.name) ? o.name : null;
          if ((m.key === "h2h" || m.key === "spreads") && !side) continue;
          if (isPlayer && (!String(o.description || "").trim() || !dir))
            continue;
          if (m.key === "totals" && !["Over", "Under"].includes(o.name))
            continue;
          if (m.key === "player_goal_scorer_anytime" && o.name !== "Yes")
            continue;
          if (
            isPlayer &&
            m.key !== "player_goal_scorer_anytime" &&
            !["Over", "Under"].includes(o.name)
          )
            continue;
          const line =
            m.key === "h2h" || m.key === "player_goal_scorer_anytime"
              ? null
              : o.point;
          if (
            line !== null &&
            (!Number.isFinite(line) || (m.key !== "spreads" && line < 0))
          )
            continue;
          // Quarter lines (2.25, 2.75) settle half-and-half; only whole and half goals are shown.
          if (sport === "soccer" && line !== null && !Number.isInteger(line * 2))
            continue;
          const settlement = isPlayer && sport !== "soccer"
            ? "skater_stats_excluding_shootout"
            : sport === "soccer"
              ? "regulation_90"
              : sport === "nhl"
              ? "including_overtime_shootout"
              : "including_overtime";
          out.push({
            game_id: g.id,
            sport,
            book: BOOK_NAMES[bookKey] as SportMarket["book"],
            market: m.key,
            period: "full_game",
            selection: isPlayer
              ? o.description
              : side === "draw"
                ? "Draw"
                : side
                  ? g[side].name
                  : o.name,
            player: isPlayer ? o.description : null,
            athlete_id: null,
            side,
            direction: dir,
            line,
            odds: o.price,
            observed_at: at,
            expires_at: new Date(
              Math.min(Date.parse(g.start_time), Date.parse(at) + 30 * 60000),
            ).toISOString(),
            settlement,
            settlement_note: isPlayer && sport === "soccer"
              ? m.key === "player_goal_scorer_anytime"
                ? "Player scores in 90 minutes plus stoppage time; own goals, extra time and shootouts do not count."
                : "Shots on target in 90 minutes plus stoppage time; extra time and shootouts do not count."
              : isPlayer
              ? "Player must appear on ice; overtime counts, shootout goals excluded. Points = goals + assists."
              : sport === "soccer"
                ? m.key === "totals"
                  ? "Goals in 90 minutes plus stoppage time; extra time and penalties excluded. A total landing exactly on the line pushes."
                  : "Result after 90 minutes plus stoppage time; extra time and penalties do not count."
                : sport === "nhl"
                ? "Full game including overtime and shootout; final official score."
                : m.key === "totals"
                  ? "Full game including overtime; a total landing exactly on the line pushes."
                  : "Full game including overtime; exact spread ties push.",
            source: meta(source),
          });
        }
      }
  }
  return out.filter((r) => r.market !== "totals" || !ambiguousTotals.has(r.game_id));
}
export function dates(now = Date.now(), back = 1, ahead = 7) {
  return Array.from({ length: back + ahead + 1 }, (_, i) =>
    new Date(now + (i - back) * 86400000)
      .toLocaleDateString("en-CA", { timeZone: "America/New_York" })
      .replaceAll("-", ""),
  );
}
export function scoreboardUrl(sport: NewSport, day: string) {
  return `https://site.api.espn.com/apis/site/v2/sports/${paths[sport]}/scoreboard?dates=${day}&limit=1000${sport === "ncaab" ? "&groups=50" : ""}`;
}
export function summaryUrl(sport: NewSport, id: string) {
  if (!/^\d+$/.test(id)) throw Error("Invalid event id");
  return `https://site.api.espn.com/apis/site/v2/sports/${paths[sport]}/summary?event=${id}`;
}

export type BookSnapshot = {
  game_id: string;
  book: string;
  market: string;
  observed_at: string;
  outcomes: {
    name: string;
    description?: string;
    point?: number;
    price: number;
    provider_updated_at?: string;
    expires_at?: string;
    period?: string;
    settlement?: string;
  }[];
};
/**
 * The other five books' quotes, held to exactly FanDuel's matching and validation, as one snapshot
 * per game, book and market. Outcomes are keyed the way Vegas Quant compares them: the side (home or
 * away) or direction (Over, Under, Yes), the player and the line.
 *
 * Every requested market gets a snapshot for every matched upcoming game and book, empty when the
 * book left it out, sent it without outcomes, or only offered stale or invalid prices. The newest
 * snapshot replaces the last one, so a price a book has withdrawn is never shown as "Best".
 */
export function bookSnapshots(
  events: unknown,
  sport: NewSport,
  games: SportGame[],
  source: SportSource,
  now = Date.now(),
  requested: readonly string[] = [],
): BookSnapshot[] {
  const out = new Map<string, BookSnapshot>();
  const at = new Date(now).toISOString();
  const markets = requested.filter((m) =>
    (allowedMarkets[sport] as readonly string[]).includes(m),
  );
  for (const e of array(Array.isArray(events) ? events : [events])) {
    if (e.sport_key !== oddsKeys[sport]) continue;
    const g = gameForEvent(e, games);
    if (
      !g ||
      Date.parse(g.start_time) <= now ||
      g.start_time_tbd ||
      g.completed
    )
      continue;
    for (const bookKey of Object.keys(BOOK_NAMES) as BookKey[])
      if (bookKey !== "fanduel")
        for (const market of markets)
          out.set(JSON.stringify([g.id, bookKey, market]), {
            game_id: g.id,
            book: BOOK_NAMES[bookKey],
            market,
            observed_at: at,
            outcomes: [],
          });
  }
  for (const bookKey of Object.keys(BOOK_NAMES) as BookKey[]) {
    if (bookKey === "fanduel") continue;
    for (const m of normalizeMarkets(
      events,
      sport,
      games,
      source,
      now,
      bookKey,
    )) {
      const k = JSON.stringify([m.game_id, bookKey, m.market]);
      const snap = out.get(k) || {
        game_id: m.game_id,
        book: BOOK_NAMES[bookKey],
        market: m.market,
        observed_at: at,
        outcomes: [],
      };
      snap.outcomes.push({
        name: (m.side || m.direction)!,
        ...(m.player ? { description: m.player } : {}),
        ...(m.line === null ? {} : { point: m.line }),
        price: m.odds,
        // ingest_sports_books keeps outcomes verbatim. observed_at orders captures,
        // including withdrawals, and must never act as the provider clock.
        ...(sport === "soccer" && m.market === "totals" ? {
          provider_updated_at: m.observed_at,
          expires_at: m.expires_at,
          period: m.period,
          settlement: m.settlement,
        } : {}),
      });
      out.set(k, snap);
    }
  }
  return [...out.values()];
}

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
    "player_shots_on_goal",
    "player_goal_scorer_anytime",
  ],
  ncaab: ["h2h", "spreads", "totals"],
  soccer: ["h2h", "totals", "player_goal_scorer_anytime", "player_shots_on_target", "player_assists"],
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
// Full-team provider aliases observed on the same scheduled opponent + kickoff in the
// retained 2026-12-29 NCAAB odds receipt. Exact aliases only: never expand every "St"
// (State vs Saint), accept nicknames alone, or use fuzzy similarity.
const collegeAliases = new Map<string, string>([
  ["Oklahoma St Cowboys", "Oklahoma State Cowboys"],
  ["Texas A&M-CC Islanders", "Texas A&M-Corpus Christi Islanders"],
  ["Coppin St Eagles", "Coppin State Eagles"],
  ["Delaware St Hornets", "Delaware State Hornets"],
  ["LIU Sharks", "Long Island University Sharks"],
  ["South Carolina St Bulldogs", "South Carolina State Bulldogs"],
  ["Florida St Seminoles", "Florida State Seminoles"],
  ["Albany Great Danes", "UAlbany Great Danes"],
  ["Indiana St Sycamores", "Indiana State Sycamores"],
  ["Mt. St. Mary's Mountaineers", "Mount St. Mary's Mountaineers"],
  ["Miss Valley St Delta Devils", "Mississippi Valley State Delta Devils"],
  ["Norfolk St Spartans", "Norfolk State Spartans"],
  ["Seattle Redhawks", "Seattle U Redhawks"],
  ["Northwestern St Demons", "Northwestern State Demons"],
  ["Alcorn St Braves", "Alcorn State Braves"],
  ["Chicago St Cougars", "Chicago State Cougars"],
  ["Illinois St Redbirds", "Illinois State Redbirds"],
  ["New Orleans Privateers", "LSU New Orleans Privateers"],
  ["Kansas St Wildcats", "Kansas State Wildcats"],
  ["Michigan St Spartans", "Michigan State Spartans"],
  ["Prairie View Panthers", "Prairie View A&M Panthers"],
  ["Murray St Racers", "Murray State Racers"],
  ["Morgan St Bears", "Morgan State Bears"],
  ["Fresno St Bulldogs", "Fresno State Bulldogs"],
  ["Arizona St Sun Devils", "Arizona State Sun Devils"],
  ["San Diego St Aztecs", "San Diego State Aztecs"],
  ["South Dakota St Jackrabbits", "South Dakota State Jackrabbits"],
].map(([book, espn]) => [key(book), key(espn)] as const));
const collegeKey = (s: string) => collegeAliases.get(key(s)) ?? key(s);
export const sameName = (a: string, b: string, sport: string) =>
  key(a) === key(b) || (sport === "soccer" && loose(a) === loose(b)) ||
  (sport === "ncaab" && collegeKey(a) === collegeKey(b));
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
  soccerKey?: string,
): Omit<SportMarket, "id">[] {
  const out: Omit<SportMarket, "id">[] = [];
  for (const e of array(Array.isArray(events) ? events : [events])) {
    if (e.sport_key !== (sport === "soccer" && soccerKey ? soccerKey : oddsKeys[sport])) continue;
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
        // NHL shots on goal are FanDuel only and need the market's own timestamp: a bookmaker-level
        // time can be newer than the shots line itself.
        const sog = sport === "nhl" && m.key === "player_shots_on_goal";
        if (sog && bookKey !== "fanduel") continue;
        const at = iso(sog || m.key === "player_assists" ? m.last_update : m.last_update || b.last_update);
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
          if (m.key === "player_assists" && (line == null || Number.isInteger(line) ||
              typeof o.description !== "string" || !["Over", "Under"].includes(o.name) ||
              Math.abs(o.price) > 100000 || o.suspended_at != null || m.suspended_at != null)) continue;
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
                : m.key === "player_assists"
                  ? "Player assists in regulation plus stoppage time. Book rules apply."
                  : "Shots on target in 90 minutes plus stoppage time; extra time and shootouts do not count."
              : sog
              ? "Official shots on goal; player must take the ice. Overtime counts; shootout attempts do not."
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
  return out;
}
export function dates(now = Date.now(), back = 1, ahead = 7) {
  return Array.from({ length: back + ahead + 1 }, (_, i) =>
    new Date(now + (i - back) * 86400000)
      .toLocaleDateString("en-CA", { timeZone: "America/New_York" })
      .replaceAll("-", ""),
  );
}
export function scoreboardUrl(sport: NewSport, day: string) {
  if (sport === "soccer" && !/^\d{8}$/.test(day)) throw Error("Expected one soccer schedule day");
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
    provider_updated_at?: string;
    price: number;
  }[];
};
/**
 * Comparison quotes, including explicitly requested FanDuel soccer assists, as one snapshot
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
  // NHL shots on goal stay FanDuel-only: no other-book comparison rows.
  const markets = requested.filter(
    (m) =>
      !(sport === "nhl" && m === "player_shots_on_goal") &&
      (allowedMarkets[sport] as readonly string[]).includes(m),
  );
  const includeFanDuel = sport === "soccer" && markets.includes("player_assists");
  for (const e of array(Array.isArray(events) ? events : [events])) {
    if (e.sport_key !== oddsKeys[sport]) continue;
    const g = gameForEvent(e, games);
    if (!g || Date.parse(g.start_time) <= now || g.start_time_tbd || g.completed) continue;
    for (const bookKey of Object.keys(BOOK_NAMES) as BookKey[]) {
      for (const market of markets) {
        if (bookKey === "fanduel" && !(includeFanDuel && market === "player_assists")) continue;
        out.set(JSON.stringify([g.id, bookKey, market]), {
          game_id: g.id,
          book: BOOK_NAMES[bookKey],
          market,
          observed_at: at,
          outcomes: [],
        });
      }
    }
  }
  for (const bookKey of Object.keys(BOOK_NAMES) as BookKey[]) {
    if (bookKey === "fanduel" && !includeFanDuel) continue;
    for (const m of normalizeMarkets(
      events,
      sport,
      games,
      source,
      now,
      bookKey,
    )) {
      if (bookKey === "fanduel" && m.market !== "player_assists") continue;
      if (m.market === "player_assists" && !markets.includes(m.market)) continue;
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
        ...(bookKey === "fanduel" ? {provider_updated_at: m.observed_at} : {}),
        price: m.odds,
      });
      out.set(k, snap);
    }
  }
  return [...out.values()];
}

// Scoreboard and summary are independent snapshots. Never attach a different event,
// a different score, or an inferred assist to the fixture.
export function soccerContributions(
  data: unknown,
  game: Omit<SportGame, "id">,
  source: SportSource,
): SportGame["contributions"] {
  const d = obj(data);
  const header = obj(d.header);
  const comp = array(header.competitions)[0];
  if (game.sport !== "soccer" || !comp ||
      String(header.id ?? comp.id) !== game.provider_id ||
      (comp.id != null && String(comp.id) !== game.provider_id) ||
      (game.completed && comp.status?.type?.completed !== true)) return;
  const players: NonNullable<SportGame["contributions"]>["players"] = [];
  const ids = new Set<string>();
  const count = (v: unknown) =>
    (typeof v === "number" || typeof v === "string") && Number.isSafeInteger(integer(v))
      ? integer(v) : null;
  for (const side of ["home", "away"] as const) {
    const teams = array(comp.competitors).filter(c => c.homeAway === side);
    const rosters = array(d.rosters).filter(r => r.homeAway === side);
    const score = game[`${side}_score`];
    const teamId = game[side].provider_id;
    if (score == null || teams.length !== 1 || rosters.length !== 1 ||
        String(teams[0].team?.id) !== teamId || count(teams[0].score) !== score ||
        String(rosters[0].team?.id) !== teamId) return;
    let goalsSum = 0, assistsSum = 0;
    for (const p of array(rosters[0].roster)) {
      const stats = array(p.stats);
      const stat = (...keys: string[]) => {
        const hits = stats.filter(s => keys.includes(s.name));
        if (hits.length !== 1) return null;
        const s = hits[0];
        return count(s.value ?? s.displayValue);
      };
      const goals = stat("totalGoals", "goals");
      const assists = stat("goalAssists", "assists");
      if (!goals && !assists) continue;
      const id = String(p.athlete?.id);
      const name = p.athlete?.displayName;
      if (!/^\d+$/.test(id) || ids.has(id) || typeof name !== "string" || !name.trim()) return;
      ids.add(id);
      goalsSum += goals ?? 0;
      assistsSum += assists ?? 0;
      if ((goals ?? 0) + (assists ?? 0) > score || goalsSum > score || assistsSum > score) return;
      players.push({ id, name: name.trim(), side, goals, assists });
    }
  }
  if (players.length) return { players, source: meta(source) };
}

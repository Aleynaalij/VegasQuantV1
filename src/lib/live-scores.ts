import { gameHubPath } from "./game-hub-path";
/**
 * Live game day (owner, Oct 31 2026): scores for games in progress and today's finals, from ESPN's
 * public scoreboard, for every sport. Games leave the Home slate once they start; this keeps them on
 * screen with the score, period and clock, and links each to its matchup.
 */
export type LiveSport = "nfl" | "nba" | "nhl" | "ncaab";

export const LIVE_PATHS: Record<LiveSport, string> = {
  nfl: "football/nfl",
  nba: "basketball/nba",
  nhl: "hockey/nhl",
  ncaab: "basketball/mens-college-basketball",
};

export const isLiveSport = (s: unknown): s is LiveSport =>
  typeof s === "string" && Object.prototype.hasOwnProperty.call(LIVE_PATHS, s);

/**
 * Sports with a live scoreboard on their desk: the live sports plus the Premier League (Mike, Dec 12:
 * live games hard to track on the soccer page). Soccer has scores only; box scores, sweats and the
 * game hub stay with LiveSport.
 */
export type ScoreSport = LiveSport | "soccer";
export const SCORE_PATHS: Record<ScoreSport, string> = {
  ...LIVE_PATHS,
  soccer: "soccer/eng.1",
};
export const isScoreSport = (s: unknown): s is ScoreSport =>
  typeof s === "string" && Object.prototype.hasOwnProperty.call(SCORE_PATHS, s);
const LOGO = /^https:\/\/a\.espncdn\.com\/[\w./-]+\.png$/;

export type LiveTeam = {
  name: string;
  abbreviation: string;
  score: number | null;
  /** ESPN's team logo, when it is one of ESPN's own images. */
  logo?: string | null;
  /** ESPN's team ID: the emblem identity for college and soccer teams. */
  teamId?: string | null;
};

export type LiveGame = {
  id: string;
  start: string;
  /** pre: not started, in: in progress (including halftime/intermission), post: final. */
  state: "pre" | "in" | "post";
  /** ESPN's short status: "Q3 4:12", "2nd Period", "Halftime", "Final/OT". */
  detail: string;
  away: LiveTeam;
  home: LiveTeam;
};

const obj = (v: unknown): Record<string, any> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, any>)
    : {};
const list = (v: unknown): Record<string, any>[] =>
  Array.isArray(v) ? v.map(obj) : [];
const score = (v: unknown) =>
  typeof v === "string" && /^\d+$/.test(v)
    ? Number(v)
    : typeof v === "number" && Number.isInteger(v)
      ? v
      : null;

/** ESPN scoreboard → games. Anything malformed is dropped, never guessed. */
export function parseScoreboard(data: unknown): LiveGame[] {
  return list(obj(data).events).flatMap((e) => {
    const c = list(e.competitions)[0];
    const type = obj(obj(e.status || c?.status).type);
    const side = (homeAway: string) => {
      const t = list(c?.competitors).find((x) => x.homeAway === homeAway);
      const team = obj(t?.team);
      return t && team.displayName
        ? {
            name: String(team.displayName),
            abbreviation: String(
              team.abbreviation || team.shortDisplayName || team.displayName,
            ),
            score: score(t.score),
            logo:
              typeof team.logo === "string" && LOGO.test(team.logo)
                ? team.logo
                : null,
            teamId: /^\d{1,9}$/.test(String(team.id ?? "")) ? String(team.id) : null,
          }
        : null;
    };
    const away = side("away"),
      home = side("home");
    const state = type.state;
    if (
      !/^\d+$/.test(String(e.id)) ||
      !away ||
      !home ||
      !["pre", "in", "post"].includes(state)
    )
      return [];
    const start = c?.date || e.date;
    if (!Number.isFinite(Date.parse(start))) return [];
    return [
      {
        id: String(e.id),
        start: new Date(start).toISOString(),
        state,
        detail: String(type.shortDetail || type.detail || ""),
        away: state === "pre" ? { ...away, score: null } : away,
        home: state === "pre" ? { ...home, score: null } : home,
      },
    ];
  });
}

/** Today's ET date and yesterday's: a game that runs past midnight ET is filed under its start day. */
export function scoreboardDays(now = Date.now()) {
  return [now - 86400000, now].map((t) =>
    new Date(t)
      .toLocaleDateString("en-CA", { timeZone: "America/New_York" })
      .replaceAll("-", ""),
  );
}

/** Multiple independently cached scoreboard days may include one event. Identical
 * twins are harmless; conflicting identities, phases, clocks or scores are not
 * ordered by array position. Omit ambiguous events rather than guess a final or
 * resurrect a stale LIVE card. Never rewrite a score. */
export function reconcileScoreboardGames(games: readonly LiveGame[]): LiveGame[] {
  const seen = new Map<string, { game: LiveGame; signature: string }>();
  const held = new Set<string>();
  for (const game of games) {
    const signature = JSON.stringify([
      game.start, game.state, game.detail, game.away.name, game.away.abbreviation,
      game.away.score, game.home.name, game.home.abbreviation, game.home.score,
    ]);
    const prior = seen.get(game.id);
    if (prior && prior.signature !== signature) held.add(game.id);
    else if (!prior) seen.set(game.id, { game, signature });
  }
  return [...seen.values()].filter(({ game }) => !held.has(game.id)).map(({ game }) => game);
}

// The route deliberately caches for 15–20s plus a bounded CDN stale window.
// An upstream HTTP Date older than two minutes can no longer qualify an
// in-progress response as live. Date is receipt time, not play observation.
export function freshLiveReceipt(receivedAt: number, now: number): boolean {
  return Number.isFinite(receivedAt) && Number.isFinite(now) &&
    receivedAt <= now && now - receivedAt <= 120_000;
}

export const FINAL_WINDOW_MS = 12 * 3600000;

/**
 * What the strip shows: every game in progress (earliest start first), then finals that ended in the
 * last 12 hours, newest first. `limit` keeps college's 150-game nights readable; games our members
 * have a stake in (`priority`) are kept first.
 */
export function liveStrip(
  games: LiveGame[],
  now = Date.now(),
  limit = 12,
  priority: (g: LiveGame) => boolean = () => false,
) {
  const unique = reconcileScoreboardGames(games);
  const byPriority = (a: LiveGame, b: LiveGame) =>
    Number(priority(b)) - Number(priority(a));
  const live = unique
    .filter((g) => g.state === "in")
    .sort(
      (a, b) => byPriority(a, b) || Date.parse(a.start) - Date.parse(b.start),
    );
  const finals = unique
    .filter(
      (g) =>
        g.state === "post" &&
        now - Date.parse(g.start) <= FINAL_WINDOW_MS + 4 * 3600000,
    )
    .sort(
      (a, b) => byPriority(a, b) || Date.parse(b.start) - Date.parse(a.start),
    );
  return {
    live: live.slice(0, limit),
    finals: finals.slice(0, Math.max(0, Math.min(6, limit - live.length))),
    more: Math.max(0, live.length - limit),
  };
}

// "Los Angeles" and "LA" are one city: ESPN names the Clippers "LA Clippers" while our NBA slate
// stores "Los Angeles Clippers" (Dec 31: their live game never matched, so the desk kept an old score).
const key = (s: string) =>
  s
    .toLowerCase()
    .replace(/^los angeles\s+/, "la ")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "");

/** The same game on our slate: identical team pair and a start within six hours. */
export function sameGame(
  g: LiveGame,
  ours: { away: string; home: string; start: string },
) {
  return (
    key(g.away.name) === key(ours.away) &&
    key(g.home.name) === key(ours.home) &&
    Math.abs(Date.parse(g.start) - Date.parse(ours.start)) <= 6 * 3600000
  );
}

/** NHL and college matchup pages use the collector's slug: away and home abbreviations plus the ESPN id. */
export const sportGameHref = (sport: "nhl" | "ncaab", g: LiveGame) =>
  gameHubPath(sport,
    `${g.away.abbreviation}-${g.home.abbreviation}-${g.id}`
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, ""),
  );


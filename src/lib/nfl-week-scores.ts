import { homeWeekStart } from "./home-week";
import { parseScoreboard, sameGame, type LiveGame } from "./live-scores";
import type { MatchupGame } from "./matchups";

const day = (t: number) =>
  new Date(t)
    .toLocaleDateString("en-CA", { timeZone: "America/New_York" })
    .replaceAll("-", "");

export function nflWeekScoreWindow(now: number) {
  const from = Date.parse(homeWeekStart(new Date(now)));
  return { from, to: now, dates: day(from) + "-" + day(now) };
}

const object = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
const finalNames = new Set([
  "STATUS_FINAL",
  "STATUS_FINAL_OVERTIME",
  "STATUS_FINAL_2OT",
]);

export type NflWeekHold = { id: string; starts: string[]; away: string | null; home: string | null };
export type NflWeekCoverage = { games: LiveGame[]; holds: NflWeekHold[] };
const validId = (v: unknown): v is string => typeof v === "string" && /^\d{1,15}$/.test(v);
const validDate = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));
const name = (v: unknown): string | null => typeof v === "string" && v.trim() ? v : null;

function holdFor(event: Record<string, unknown>, comp: Record<string, unknown>): NflWeekHold {
  const teams = Array.isArray(comp.competitors) ? comp.competitors.map(object) : [];
  const side = (which: string) => name(object(teams.find(t => t.homeAway === which)?.team).displayName);
  return {id: String(event.id), starts: [event.date, comp.date].filter(validDate), away: side("away"), home: side("home")};
}

/** Preserve contradictory/retracted identities; an unidentifiable malformed row
 * invalidates the aggregate instead of silently authorizing a stale live fallback. */
export function parseNflWeekCoverage(body: unknown, now: number): NflWeekCoverage {
  const events = object(body).events;
  if (!Array.isArray(events)) throw new Error("Unreadable NFL scoreboard");
  const { from, to } = nflWeekScoreWindow(now);
  const counts = new Map<string, number>();
  for (const raw of events) {
    const id = String(object(raw).id ?? "");
    if (!validId(id)) throw new Error("Unidentifiable NFL scoreboard event");
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const games: LiveGame[] = [], holds: NflWeekHold[] = [];
  for (const raw of events) {
    const event = object(raw);
    const id = String(event.id);
    const comps = Array.isArray(event.competitions) ? event.competitions.map(object) : [];
    const comp = comps[0] ?? {};
    const hold = holdFor(event, comp);
    const eventStatus = object(object(event.status).type);
    const compStatus = object(object(comp.status).type);
    const status = event.status == null ? compStatus : eventStatus;
    const score = parseScoreboard({events: [event]})[0];
    const teams = Array.isArray(comp.competitors) ? comp.competitors.map(object) : [];
    if (counts.get(id) !== 1 || comps.length !== 1 || String(comp.id ?? "") !== id ||
        !validDate(event.date) || !validDate(comp.date) || Date.parse(event.date) !== Date.parse(comp.date) ||
        teams.length !== 2 || teams.filter(t => t.homeAway === "home").length !== 1 ||
        teams.filter(t => t.homeAway === "away").length !== 1 || !hold.away || !hold.home || !score ||
        (event.status != null && comp.status != null &&
          ["state", "completed", "name"].some(k => eventStatus[k] !== compStatus[k]))) {
      holds.push(hold);
      continue;
    }
    const tip = Date.parse(score.start);
    if (tip < from) continue;
    if ((status.state === "pre" || status.state === "in") &&
        status.completed === false &&
        ["STATUS_SCHEDULED", "STATUS_IN_PROGRESS", "STATUS_HALFTIME", "STATUS_END_PERIOD"].includes(String(status.name))) continue;
    if (status.state === "post" && status.completed === true && finalNames.has(String(status.name)) &&
        tip <= to && [score.away.score, score.home.score].every(v => v !== null && Number.isInteger(v) && v >= 0 && v <= 999)) {
      games.push(score);
    } else holds.push(hold);
  }
  return {games, holds};
}

export function parseNflWeekFinals(body: unknown, now: number): LiveGame[] {
  return parseNflWeekCoverage(body, now).games;
}

function validTeam(v: unknown) {
  const t = object(v);
  return !!name(t.name) && !!name(t.abbreviation) && typeof t.score === "number" &&
    Number.isInteger(t.score) && t.score >= 0 && t.score <= 999;
}
/** Validate successful response rows as well as the envelope; never cast an arbitrary array. */
export function isNflWeekCoverage(v: unknown): v is NflWeekCoverage {
  const c = object(v);
  if (!Array.isArray(c.games) || !Array.isArray(c.holds)) return false;
  const gameIds = new Set<string>();
  for (const raw of c.games) {
    const g = object(raw);
    if (!validId(g.id) || gameIds.has(g.id) || !validDate(g.start) || g.state !== "post" ||
        typeof g.detail !== "string" || !validTeam(g.away) || !validTeam(g.home)) return false;
    gameIds.add(g.id);
  }
  return c.holds.every(raw => {
    const h = object(raw);
    return validId(h.id) && !gameIds.has(h.id) && Array.isArray(h.starts) && h.starts.every(validDate) &&
      (h.away === null || !!name(h.away)) && (h.home === null || !!name(h.home));
  });
}

/** Once a final or HOLD has been observed, omission alone cannot authorize LIVE again. */
export function mergeNflWeekCoverage(prior: NflWeekCoverage, next: NflWeekCoverage): NflWeekCoverage {
  const finals = new Set(next.games.map(g => g.id));
  const holds = [...next.holds];
  for (const h of [...prior.holds, ...prior.games.map(g => ({id:g.id, starts:[g.start], away:g.away.name, home:g.home.name}))]) {
    if (!finals.has(h.id) && !holds.some(n => n.id === h.id && n.away === h.away && n.home === h.home &&
      h.starts.every(d => n.starts.includes(d)))) holds.push(h);
  }
  return {games: next.games, holds};
}

// Members have the canonical provider ID; the guest projection has only the
// public teams and scheduled kickoff. Require exact kickoff for guests and never
// accept a team-only or ambiguous match.
export function exactNflScore(
  game: MatchupGame,
  scores: LiveGame[],
  now: number,
) {
  if (
    (game.provider_id != null && !/^\d{1,15}$/.test(game.provider_id)) ||
    game.kickoff_tbd ||
    !(Date.parse(game.kickoff) <= now)
  )
    return;
  const matches = scores.filter(
    (s) =>
      /^\d{1,15}$/.test(s.id) &&
      (game.provider_id
        ? s.id === game.provider_id
        : Date.parse(s.start) === Date.parse(game.kickoff)) &&
      day(Date.parse(s.start)) === day(Date.parse(game.kickoff)) &&
      sameGame(s, {
        away: game.away_team,
        home: game.home_team,
        start: game.kickoff,
      }),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

/** Match a HOLD by canonical ID, exact guest identity, or the matching stale live ID. */
export function nflWeekHeld(game: MatchupGame, holds: NflWeekHold[], live: LiveGame[], now: number) {
  const stale = exactNflScore(game, live, now);
  const key = (v: string) => v.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
  return holds.some(h => h.id === game.provider_id || h.id === stale?.id ||
    (!!h.away && !!h.home && h.starts.some(d => Date.parse(d) === Date.parse(game.kickoff)) &&
      key(h.away) === key(game.away_team) && key(h.home) === key(game.home_team)));
}

/** A canonical desk final owns its result on this surface; never render a
 * duplicate ordinary scoreboard result (live OR final) beside it. */
export function nflDeskStripScore(candidate: LiveGame, holds: NflWeekHold[],
  desk: {game: MatchupGame; blocked: boolean; score?: LiveGame}[], now: number) {
  return !holds.some(h => h.id === candidate.id) && !desk.some(({game, blocked, score}) =>
    (blocked || score?.state === "post") && !!exactNflScore(game, [candidate], now));
}

/** Public weekly scores are separate from the ordinary live feed and member odds.
 * Stored finals must already have passed storedFinal's canonical provenance gate. */
export function nflDeskScore(
  game: MatchupGame,
  weekly: LiveGame[],
  live: LiveGame[],
  stored: LiveGame | undefined,
  now: number,
  blocked = false,
  holds: NflWeekHold[] = [],
) {
  if (blocked) return undefined;
  if (!stored && nflWeekHeld(game, holds, live, now)) return undefined;
  return (
    stored ??
    exactNflScore(
      game,
      weekly.filter((s) => s.state === "post"),
      now,
    ) ??
    exactNflScore(
      game,
      live.filter((s) => s.state === "in"),
      now,
    )
  );
}

/** ESPN's NFL scoreboard accepts single-day requests; do not treat a failed day as empty. */
export function nflWeekDates(now: number) {
  const { from } = nflWeekScoreWindow(now);
  const first = day(from), last = day(now);
  const start = Date.UTC(+first.slice(0,4), +first.slice(4,6)-1, +first.slice(6));
  const dates: string[] = [];
  for (let i = 0; i < 8; i++) {
    const date = new Date(start + i*86400000).toISOString().slice(0,10).replaceAll("-", "");
    if (date > last) break;
    dates.push(date);
  }
  return dates;
}
export async function fetchNflWeekFinals(now = Date.now()) {
  const days = await Promise.all(nflWeekDates(now).map(async date => {
    const r = await fetch("https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=" + date, { next: { revalidate: 60 }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error("NFL scoreboard unavailable");
    const events = object(await r.json()).events;
    if (!Array.isArray(events)) throw new Error("Unreadable NFL scoreboard");
    return events;
  }));
  return parseNflWeekCoverage({ events: days.flat() }, now);
}


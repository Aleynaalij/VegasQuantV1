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

/** Only explicit terminal results in the current Eastern desk week. Never turn a
 * cancellation or missing score into a final. Duplicate provider IDs fail closed. */
export function parseNflWeekFinals(body: unknown, now: number): LiveGame[] {
  const events = object(body).events;
  if (!Array.isArray(events)) throw new Error("Unreadable NFL scoreboard");
  const { from, to } = nflWeekScoreWindow(now);
  const counts = new Map<string, number>();
  for (const raw of events) {
    const id = String(object(raw).id ?? "");
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return events.flatMap((raw) => {
    const event = object(raw);
    const id = String(event.id ?? "");
    if (
      !/^\d{1,15}$/.test(id) ||
      counts.get(id) !== 1 ||
      !Array.isArray(event.competitions) ||
      event.competitions.length !== 1
    )
      return [];
    const comp = object(event.competitions[0]);
    if (String(comp.id ?? "") !== id) return [];
    const eventStatus = object(object(event.status).type);
    const compStatus = object(object(comp.status).type);
    const status = event.status == null ? compStatus : eventStatus;
    if (event.status != null && comp.status != null &&
      ["state", "completed", "name"].some(k => eventStatus[k] !== compStatus[k])) return [];
    if (
      status.state !== "post" ||
      status.completed !== true ||
      !finalNames.has(String(status.name))
    )
      return [];
    if (
      !Array.isArray(comp.competitors) ||
      comp.competitors.length !== 2 ||
      comp.competitors.filter((v) => object(v).homeAway === "home").length !==
        1 ||
      comp.competitors.filter((v) => object(v).homeAway === "away").length !== 1
    )
      return [];
    const score = parseScoreboard({ events: [event] })[0];
    if (!score || score.state !== "post") return [];
    const tip = Date.parse(score.start);
    if (
      !(tip >= from && tip <= to) ||
      [score.away.score, score.home.score].some(
        (v) => v === null || !Number.isInteger(v) || v < 0 || v > 999,
      )
    )
      return [];
    return [score];
  });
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

/** Public weekly scores are separate from the ordinary live feed and member odds.
 * Stored finals must already have passed storedFinal's canonical provenance gate. */
export function nflDeskScore(
  game: MatchupGame,
  weekly: LiveGame[],
  live: LiveGame[],
  stored: LiveGame | undefined,
  now: number,
  blocked = false,
) {
  if (blocked) return undefined;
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
  return parseNflWeekFinals({ events: days.flat() }, now);
}

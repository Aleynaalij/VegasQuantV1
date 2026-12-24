import { homeWeekStart } from "./home-week";
import { moneylineRead, type MoneylineRead } from "./home-props";
import type { MatchupGame } from "./matchups";
import { nflTeamCode } from "./nfl-teams";

export const code = (name: string) => nflTeamCode(name)?.toUpperCase() || name;
export const fixture = (g: MatchupGame) => ({
  id: g.id,
  away: g.away_team,
  home: g.home_team,
  start: g.kickoff,
});
export const matchup = (g: MatchupGame) =>
  code(g.away_team) + " @ " + code(g.home_team);
export const near = (current: number | null, target: number) =>
  current !== null && current >= target * 0.9 && current < target;
export function weekly(games: MatchupGame[], now: number, slug: string | null) {
  const ordered = games
    .filter(
      (g) =>
        (!g.sport || g.sport === "nfl") &&
        Number.isFinite(Date.parse(g.kickoff)),
    )
    .sort((x, y) => Date.parse(x.kickoff) - Date.parse(y.kickoff));
  const start = Date.parse(homeWeekStart(new Date(now)));
  const next = ordered.find(
    (g) =>
      Date.parse(g.kickoff) >= start &&
      Date.parse(g.kickoff) < now + 7 * 86400000,
  );
  const anchor =
    ordered.find(
      (g) =>
        g.slug === slug &&
        Date.parse(g.kickoff) >= start &&
        Date.parse(g.kickoff) < now + 7 * 86400000,
    ) ?? next;
  if (!anchor) return [];
  // ESPN restarts week numbering for the postseason within the same season.
  const windowStart = homeWeekStart(new Date(anchor.kickoff));
  return ordered.filter((g) =>
    anchor.week && anchor.season
      ? g.season === anchor.season &&
        g.week === anchor.week &&
        homeWeekStart(new Date(g.kickoff)) === windowStart
      : Date.parse(g.kickoff) >= start &&
        Date.parse(g.kickoff) < now + 7 * 86400000,
  );
}

/** Upcoming weather coverage is scoped to the input slate (full or visible). */
export function weatherWindow(games: MatchupGame[], now: number) {
  return games.filter((game) => {
    const kickoff = Date.parse(game.kickoff);
    return !game.kickoff_tbd && kickoff > now && kickoff <= now + 36 * 3600000;
  });
}

type Outcome = { name: string; price: number; point?: number };
export type Stored = {
  game_id: string;
  kind: string;
  source?: string;
  recorded_at: string;
  observed_at: string | null;
  payload: {
    book?: string;
    market?: string;
    outcomes?: Outcome[];
    provider_updated_at?: string;
    player?: string;
    team?: string;
    injury?: string;
    position?: string;
    status?: string;
  } | null;
};
type Quote = { at: number; first: Outcome; second: Outcome };
export type Board = {
  h2h?: Quote & { split: MoneylineRead };
  spreads?: Quote;
  totals?: Quote;
  injuries: {
    team: string;
    player: string;
    status: string;
    at: number;
    reason?: string;
    position?: string;
  }[];
};
const stamp = (row: Stored) =>
  Date.parse(
    row.payload?.provider_updated_at || row.observed_at || row.recorded_at,
  );
export function snapshot(g: MatchupGame, rows: Stored[], now: number) {
  const result: Board = { injuries: [] };
  const seen = new Set<string>();
  for (const r of rows
    .filter((r) => r.game_id === g.id)
    .sort(
      (a, b) =>
        stamp(b) - stamp(a) ||
        Date.parse(b.recorded_at) - Date.parse(a.recorded_at),
    )) {
    const p = r.payload,
      at = stamp(r);
    if (!p || !(at <= now) || now - at > 48 * 3600000) continue;
    if (r.kind === "injury") {
      const { team, player, status, injury, position } = p;
      if (
        typeof team !== "string" ||
        ![code(g.home_team), code(g.away_team)].includes(code(team)) ||
        typeof player !== "string" ||
        !player.trim()
      )
        continue;
      const key = code(team) + "/" + player;
      if (seen.has(key)) continue;
      seen.add(key);
      if (typeof status === "string" && status.trim())
        result.injuries.push({
          team: code(team),
          player,
          status,
          at,
          position: typeof position === "string" ? position : undefined,
          reason: typeof injury === "string" ? injury : undefined,
        });
      continue;
    }
    const m = p.market;
    if (
      r.kind !== "odds" ||
      now - at > 6 * 3600000 ||
      p.book !== "FanDuel" ||
      !m ||
      seen.has(m) ||
      now >= Date.parse(g.kickoff) ||
      g.kickoff_tbd
    )
      continue;
    seen.add(m);
    const o = p.outcomes;
    if (
      !Array.isArray(o) ||
      o.length !== 2 ||
      !o.every(
        (a) =>
          typeof a?.name === "string" &&
          Number.isFinite(a.price) &&
          Math.abs(a.price) >= 100,
      )
    )
      continue;
    const side = (name: string) =>
      o.find((a) => a.name.trim().toLowerCase() === name.trim().toLowerCase());
    const first = side(m === "totals" ? "Over" : g.away_team),
      second = side(m === "totals" ? "Under" : g.home_team);
    if (!first || !second || first === second) continue;
    const q = { first, second, at };
    if (m === "h2h") {
      const split = moneylineRead(o, g.home_team, g.away_team);
      if (split) result.h2h = { ...q, split };
    } else if (
      typeof first.point === "number" &&
      Number.isFinite(first.point)
    ) {
      if (m === "spreads" && second.point === -first.point) result.spreads = q;
      if (m === "totals" && first.point > 0 && second.point === first.point)
        result.totals = q;
    }
  }
  return result;
}

// A published research quote is historical; the eight-hour publication window
// is an upper bound for desk actions, not a representation of current pricing.
export function researchQuoteHold(row: { kind: string; quote: string | null; quote_observed_at: string | null }, now: number): string | null {
  if (row.kind !== "RESEARCH") return null;
  const observed = Date.parse(row.quote_observed_at || "");
  if (!row.quote || !Number.isFinite(observed) || observed > now) return "Unverified quote";
  return now - observed > 8 * 3600000 ? "Stale quote" : null;
}

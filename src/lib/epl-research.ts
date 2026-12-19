import { forecast } from "../../scripts/research/epl-preview";
import type { ModelMatch } from "../../supabase/functions/soccer-paper/model";
import { matchState } from "./soccer-desk";
import type { SportGame } from "./sport-contract";
import { gateForecast } from "./competition-validation";

export function results(rows: unknown): ModelMatch[] {
  if (!Array.isArray(rows) || rows.length > 1600)
    throw Error("Invalid results");
  return rows
    .map((row) => {
      if (!Array.isArray(row) || row.length !== 10)
        throw Error("Invalid match");
      const [kickoff, home, away, hg, ag, hs, as, hst, ast, red] = row;
      const count = (v: unknown) =>
        typeof v === "number" && Number.isInteger(v) && v >= 0;
      if (
        !Number.isSafeInteger(kickoff) ||
        typeof home !== "string" ||
        typeof away !== "string" ||
        !home ||
        !away ||
        home === away ||
        !count(hg) ||
        !count(ag) ||
        ![hs, as, hst, ast].every((v) => v === null || count(v)) ||
        typeof red !== "boolean"
      )
        throw Error("Invalid stats");
      return {
        kickoff,
        home,
        away,
        hg,
        ag,
        hs,
        as,
        hst,
        ast,
        red,
        homeXI: [],
        awayXI: [],
      };
    })
    .sort((a, b) => a.kickoff - b.kickoff);
}
function score(m: ModelMatch) {
  return {
    date: new Date(m.kickoff).toISOString().slice(0, 10),
    home: m.home,
    away: m.away,
    hg: m.hg,
    ag: m.ag,
  };
}
export function team(rows: ModelMatch[], name: string, side: "home" | "away") {
  const games = rows.filter((m) => m.home === name || m.away === name);
  const stats = (sample: ModelMatch[]) => {
    const n = sample.length;
    if (!n) return null;
    const pairs = sample.map((m) =>
      m.home === name ? [m.hg, m.ag] : [m.ag, m.hg],
    );
    const wins = pairs.filter(([a, b]) => a > b).length,
      draws = pairs.filter(([a, b]) => a === b).length;
    return {
      n,
      wins,
      draws,
      losses: n - wins - draws,
      scored: pairs.reduce((s, p) => s + p[0], 0) / n,
      allowed: pairs.reduce((s, p) => s + p[1], 0) / n,
      btts: pairs.filter(([a, b]) => a * b > 0).length / n,
      over15: pairs.filter(([a, b]) => a + b >= 2).length / n,
      over25: pairs.filter(([a, b]) => a + b >= 3).length / n,
    };
  };
  return {
    name,
    overall: stats(games),
    venue: stats(games.filter((m) => m[side] === name)),
    recent: games.slice(-5).reverse().map(score),
  };
}
export function research(history: ModelMatch[], g: SportGame, now: number) {
  if (
    g.sport !== "soccer" ||
    g.start_time_tbd ||
    g.neutral_site ||
    matchState(g, now) !== "upcoming"
  )
    return null;
  const start = Date.parse(g.start_time),
    home = g.home.name,
    away = g.away.name;
  const cutoff = Math.min(now, Math.floor(start / 86400000) * 86400000);
  const prior = history.filter((m) => m.kickoff < cutoff);
  const last = prior.at(-1);
  if (!last || now - last.kickoff > 21 * 86400000) return null;
  const season = prior.filter((m) => m.kickoff >= Date.UTC(g.season, 6, 1));
  const left = team(season, home, "home"),
    right = team(season, away, "away");
  if (!left.overall || !right.overall) return null;
  return {
    records: [...new Set(season.flatMap((m) => [m.home, m.away]))]
      .map((name) => {
        const { wins, draws, losses } = team(season, name, "home").overall!;
        return { name, wins, draws, losses, points: 3 * wins + draws };
      })
      .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name)),
    id: g.id,
    start: g.start_time,
    through: score(last).date,
    home: left,
    away: right,
    // Only markets that passed the Premier League's walk-forward test (competition-validation.ts).
    model: gateForecast(forecast(prior, home, away, start), "eng.1", now),
    meetings: prior
      .filter(
        (m) =>
          (m.home === home && m.away === away) ||
          (m.home === away && m.away === home),
      )
      .slice(-6)
      .reverse()
      .map(score),
  };
}
export type Report = NonNullable<ReturnType<typeof research>>;

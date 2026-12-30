import { forecast } from "../../scripts/research/epl-preview";
import { team } from "./epl-research";
import type { SportGame } from "./sport-contract";
import type { Competition } from "./soccer-competitions";
import { matchState } from "./soccer-desk";
import type { ModelMatch } from "../../supabase/functions/soccer-paper/model";
import { VALIDATION, gateForecast } from "./competition-validation";
import { readStats } from "../../supabase/functions/competition-sync/stats";

const DAY = 86400000;
const tournaments = new Set<Competition>([
  "eng.fa",
  "ita.coppa_italia",
  "uefa.champions",
  "uefa.europa",
]);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export { historyBlocks } from "../../supabase/functions/competition-sync/period";

export function competitionReport(
  league: Competition,
  game: SportGame,
  games: SportGame[],
  now: number,
  missing = 0,
  validation = VALIDATION,
) {
  const valid = (g: SportGame) =>
    g.sport === "soccer" &&
    g.id === league + ":" + g.provider_id &&
    /^\d+$/.test(g.provider_id) &&
    [g.home, g.away].every((t) => /^\d+$/.test(t.provider_id)) &&
    g.home.provider_id !== g.away.provider_id;
  if (league === "eng.1" || !valid(game))
    throw Error("Invalid fixture identity");
  const start = Date.parse(game.start_time);
  const cutoff = Math.floor(Math.min(start, now) / DAY) * DAY;
  const prior = new Map<string, SportGame>();
  for (const g of games) {
    if (
      !valid(g) ||
      g.id === game.id ||
      !g.completed ||
      g.status !== "STATUS_FULL_TIME" ||
      !(Date.parse(g.start_time) < cutoff) ||
      ![g.home_score, g.away_score].every(
        (x) => x != null && Number.isInteger(x) && x >= 0,
      )
    )
      continue;
    if (!prior.has(g.id) || prior.get(g.id)!.updated_at < g.updated_at)
      prior.set(g.id, g);
  }
  const rows = [...prior.values()].sort(
    (a, b) => Date.parse(a.start_time) - Date.parse(b.start_time),
  );
  const names = new Map<string, string>();
  for (const g of [...rows, game])
    for (const t of [g.home, g.away]) names.set(t.provider_id, t.name);
  const h = game.home.provider_id,
    a = game.away.provider_id;
  // Scores plus each match's team shots and red cards, as the Premier League model reads them. A
  // match without stored stats falls back to goals; no XI adjustments without lineups.
  const matches = rows.map(
    (g): ModelMatch => ({
      kickoff: Date.parse(g.start_time),
      home: g.home.provider_id,
      away: g.away.provider_id,
      hg: g.home_score!,
      ag: g.away_score!,
      ...readStats((g as SportGame & { stats?: unknown }).stats),
      homeXI: [],
      awayXI: [],
    }),
  );
  const season = matches.filter((_, i) => rows[i].season === game.season);
  const side = (id: string, venue: "home" | "away") => {
    const t = team(season, id, venue);
    return {
      ...t,
      name: names.get(id)!,
      recent: team(matches, id, venue).recent.map((m) => ({
        ...m,
        result:
          m.hg === m.ag ? "D" : m.hg > m.ag === (id === m.home) ? "W" : "L",
        home: names.get(m.home)!,
        away: names.get(m.away)!,
      })),
    };
  };
  const latest = matches.at(-1)?.kickoff;
  const home = side(h, "home"),
    away = side(a, "away");
  const reason =
    matchState(game, now) !== "upcoming" || game.start_time_tbd
      ? "Forecast closed or kickoff unconfirmed"
      : tournaments.has(league) || game.neutral_site
        ? "No validated home-advantage model for this format"
        : missing
          ? "History unavailable for part of this window"
          : !latest || !home.overall || !away.overall
            ? "Insufficient season history"
            : now - latest > 21 * DAY
              ? "Stale results"
              : null;
  const raw = reason ? null : forecast(matches, h, a, start);
  // Only markets that beat this league's base rate in the walk-forward test are published; the
  // rest stay in the admin review queue (src/lib/competition-validation.ts).
  const gated = gateForecast(raw, league, now, validation);
  // The goals markets were validated on shot-based history: until every match in the year before
  // kickoff has its stats stored (the backfill), they stay held. Home/draw/away is unaffected.
  const year = rows.filter((g) => cutoff - Date.parse(g.start_time) <= 365 * DAY);
  const withStats = year.length > 0 && year.every((g) => {
    const { hs, as, hst, ast } = readStats((g as SportGame & { stats?: unknown }).stats);
    return hs !== null && as !== null && hst !== null && ast !== null;
  });
  const model =
    gated && !withStats
      ? { ...gated, over: null, over15: null, btts: null }
      : gated;
  return {
    id: game.id,
    start: game.start_time,
    home,
    away,
    missing,
    through: latest ? iso(latest) : null,
    meetings: rows
      .filter(
        (g) =>
          [h, a].includes(g.home.provider_id) &&
          [h, a].includes(g.away.provider_id),
      )
      .slice(-5)
      .reverse()
      .map((g) => ({
        id: g.id,
        date: g.start_time.slice(0, 10),
        home: names.get(g.home.provider_id)!,
        away: names.get(g.away.provider_id)!,
        hg: g.home_score!,
        ag: g.away_score!,
      })),
    model,
    reason: model
      ? null
      : raw
        ? "Forecast under review for this league"
        : (reason ?? "Insufficient model history or unstable fit"),
  };
}
export type CompetitionReport = ReturnType<typeof competitionReport>;

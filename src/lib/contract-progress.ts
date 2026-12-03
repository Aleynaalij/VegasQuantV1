/**
 * Nightly progress reconciliation for tracked NFL incentives, from nflverse weekly player stats.
 * Pure functions, no I/O: scripts/contract-progress/run.ts fetches and writes.
 *
 * A snapshot records facts (the season figure to date, games played, games left) and the
 * calculations on them (percent complete, remaining, needed per game). It never says or implies that
 * a player will chase or reach a number (docs/contract-intelligence/README.md §6).
 */
import { analyzeIncentive, type GameLine, type Measure } from "./contract-intelligence";
import type { StatRow } from "./nfl-weekly-cards";

/**
 * The nflverse columns each category sums, per game. The feed has a row only for a game in which the
 * player recorded a statistic, so appearances (games_played) and per-game averages cannot be
 * reconciled from it and are skipped (Codex, #340); season totals are exact, since a missing game
 * adds zero.
 */
export const NFL_STAT_FIELDS: Record<string, string[]> = {
  passing_yards: ["passing_yards"],
  passing_tds: ["passing_tds"],
  rushing_yards: ["rushing_yards"],
  rushing_tds: ["rushing_tds"],
  receiving_yards: ["receiving_yards"],
  receiving_tds: ["receiving_tds"],
  receptions: ["receptions"],
  sacks: ["def_sacks"],
  interceptions: ["def_interceptions"],
  // Combined tackles: solo, plus tackles made with an assist, plus assists on another's tackle. nflverse
  // keeps the middle group in its own column (Codex, #340).
  tackles: ["def_tackles_solo", "def_tackles_with_assist", "def_tackle_assists"],
};

/** Measures the reconciliation can compute from a weekly stat line. */
export const RECONCILED_MEASURES: Measure[] = ["total"];

export type TrackedIncentive = {
  id: string;
  season: number;
  category: string;
  measure: Measure;
  threshold: number | null;
  /** The player's GSIS id (contract_players.league_player_id). */
  gsisId: string;
  /** contracts.team, in nflverse team codes; used when the player has no game this season yet. */
  team: string;
};

export type ProgressSnapshot = {
  incentive_id: string;
  as_of: string;
  stat_value: number;
  games_played: number;
  games_remaining: number;
  stat_source: "nflverse";
  computed: Record<string, unknown>;
};

export type SkipReason = "unsupported_category" | "unsupported_measure" | "no_season_data" | "wrong_season" | "negative_total";

/** The NFL season a date falls in: from March, the season that starts that September. */
export const nflSeasonOf = (d: Date) => (d.getUTCMonth() >= 2 ? d.getUTCFullYear() : d.getUTCFullYear() - 1);

/** Regular-season games per team: 17 since 2021. */
export const regularSeasonGames = (season: number) => (season >= 2021 ? 17 : 16);

const num = (v: string | undefined) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round1 = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return r === 0 ? 0 : r;
};

/**
 * One snapshot per supported incentive. `rows` is one season's stats_player_week file; only
 * regular-season rows count. Games left = the regular season less the games his current team has
 * played: the contract's team when its code appears in the data, else the team on his latest line.
 */
export function reconcileNfl(
  incentives: TrackedIncentive[],
  rows: StatRow[],
  season: number,
  asOf: Date,
): { snapshots: ProgressSnapshot[]; skipped: { id: string; reason: SkipReason }[] } {
  const reg = rows.filter((r) => (r.season_type || "REG") === "REG" && num(r.season) === season);
  const teamGames = new Map<string, Set<string>>();
  for (const r of reg) {
    const s = teamGames.get(r.team) ?? new Set<string>();
    s.add(r.game_id || `w${r.week}`);
    teamGames.set(r.team, s);
  }
  const throughWeek = Math.max(0, ...reg.map((r) => num(r.week)));
  const snapshots: ProgressSnapshot[] = [];
  const skipped: { id: string; reason: SkipReason }[] = [];

  for (const inc of incentives) {
    const fields = NFL_STAT_FIELDS[inc.category];
    if (!fields) {
      skipped.push({ id: inc.id, reason: "unsupported_category" });
      continue;
    }
    if (!RECONCILED_MEASURES.includes(inc.measure)) {
      skipped.push({ id: inc.id, reason: "unsupported_measure" });
      continue;
    }
    if (inc.season !== season) {
      skipped.push({ id: inc.id, reason: "wrong_season" });
      continue;
    }
    if (!reg.length) {
      skipped.push({ id: inc.id, reason: "no_season_data" });
      continue;
    }
    const mine = reg.filter((r) => r.player_id === inc.gsisId).sort((a, b) => num(a.week) - num(b.week));
    const games: GameLine[] = mine.map((r) => ({
      date: `${season} week ${num(r.week)}`,
      value: fields.reduce((s, f) => s + num(r[f]), 0),
      opponent: r.opponent_team || undefined,
    }));
    // The contract names his current team. A traded player keeps his old team on his latest stat line
    // until he records one for the new club, so the contract wins whenever its code is in this
    // season's data (Codex, #340); otherwise his latest line does.
    const team = teamGames.has(inc.team) || !mine.length ? inc.team : mine[mine.length - 1].team;
    const left = Math.max(0, regularSeasonGames(season) - (teamGames.get(team)?.size ?? 0));
    // A season can net negative yards. Progress values are non-negative in the schema, so it is skipped
    // with a reason rather than written as zero (Codex, #340).
    const total = games.reduce((t, g) => t + g.value, 0);
    if (total < 0) {
      skipped.push({ id: inc.id, reason: "negative_total" });
      continue;
    }
    const a = analyzeIncentive(
      {
        id: inc.id,
        league: "nfl",
        player: "",
        team,
        season,
        category: inc.category,
        measure: inc.measure,
        threshold: inc.threshold,
        payoutUsd: null,
        conditions: [],
        teamDependent: false,
        verification: "unverified",
        status: "active",
        lastVerifiedAt: null,
        sources: [],
      },
      { asOf: asOf.toISOString(), games, gamesRemaining: left },
      { draws: 0 },
    );
    snapshots.push({
      incentive_id: inc.id,
      as_of: asOf.toISOString(),
      stat_value: round1(a.facts.current ?? 0),
      games_played: games.length,
      games_remaining: left,
      stat_source: "nflverse",
      computed: {
        season,
        through_week: throughWeek,
        team,
        category: inc.category,
        measure: inc.measure,
        threshold: inc.threshold,
        stat_fields: fields,
        games_basis: "games_played counts games with a recorded statistic in nflverse, not every appearance",
        percent_complete: a.calculations.percentComplete,
        remaining: a.calculations.remaining,
        required_per_game: a.calculations.requiredPerGame,
        attainability: a.calculations.attainability,
        assumptions: a.calculations.assumptions,
        method:
          "nflverse stats_player_week, regular season only. Games left are the regular season less the games his team has played.",
      },
    });
  }
  return { snapshots, skipped };
}

/** True when a new snapshot would only repeat the latest one. */
export const unchanged = (
  prev: { stat_value: number | string; games_played: number; games_remaining: number } | undefined,
  next: ProgressSnapshot,
) =>
  !!prev &&
  Number(prev.stat_value) === next.stat_value &&
  prev.games_played === next.games_played &&
  prev.games_remaining === next.games_remaining;

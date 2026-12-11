/**
 * Nightly progress reconciliation for tracked NFL incentives, from nflverse weekly player stats.
 * Pure functions, no I/O: scripts/contract-progress/run.ts fetches and writes.
 *
 * A snapshot records facts (the season figure to date, games played, games left) and the
 * calculations on them (percent complete, remaining, needed per game). It never says or implies that
 * a player will chase or reach a number (docs/contract-intelligence/README.md §6).
 */
import { analyzeIncentive, type GameLine, type Measure } from "./contract-intelligence";
import { NFL_ABBR, type StatRow } from "./nfl-weekly-cards";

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

export type SkipReason =
  | "unsupported_category"
  | "unsupported_measure"
  | "no_season_data"
  | "wrong_season"
  | "negative_total"
  | "player_not_in_data"
  | "unknown_team";

/** The 32 nflverse team codes. */
export const NFL_TEAMS = new Set(Object.values(NFL_ABBR));

/** Columns the job reads. A file without any of them is refused. */
export const REQUIRED_COLUMNS = [
  "player_id",
  "season",
  "week",
  "season_type",
  "game_id",
  "team",
  ...new Set(Object.values(NFL_STAT_FIELDS).flat()),
];

/**
 * Refuse a malformed file instead of letting bad values become zeros (Elo, #340): every required
 * column present; every row with a game id, a known team, this season, a week and a season type;
 * every stat a plain number (no blank or NA); and one row per player per game. A row with a blank
 * player id (nflverse could not identify the player; 12 in the 2026 file) cannot match anyone, so it
 * is left out and counted; a filled-in id that is not a GSIS id is an error. Messages give counts
 * only, since job logs are public. Returns the rows that count.
 */
export function validateNflRows(rows: StatRow[], season: number): { rows: StatRow[]; unidentified: number } {
  if (!rows.length) return { rows, unidentified: 0 };
  const missing = REQUIRED_COLUMNS.filter((c) => !(c in rows[0]));
  if (missing.length) throw new Error(`Invalid nflverse data: ${missing.length} required column(s) missing`);
  const stats = REQUIRED_COLUMNS.slice(6);
  const problems: Record<string, number> = {};
  const add = (k: string) => (problems[k] = (problems[k] ?? 0) + 1);
  const seen = new Set<string>();
  const kept: StatRow[] = [];
  let unidentified = 0;
  for (const r of rows) {
    if (!r.player_id) {
      unidentified++;
      continue;
    }
    kept.push(r);
    if (!/^\d{2}-\d{7}$/.test(r.player_id)) add("rows with a malformed player id");
    if (!r.game_id) add("rows without a game id");
    if (!NFL_TEAMS.has(r.team)) add("rows with an unknown team");
    if (r.season !== String(season)) add("rows from another season");
    if (!/^([1-9]|1\d|2[0-2])$/.test(r.week ?? "")) add("rows with an invalid week");
    if (r.season_type !== "REG" && r.season_type !== "POST") add("rows with an unknown season type");
    if (stats.some((f) => !/^-?\d+(\.\d+)?$/.test(r[f] ?? ""))) add("rows with a blank or non-numeric stat");
    const key = `${r.player_id}|${r.game_id}`;
    if (seen.has(key)) add("duplicate player-game rows");
    seen.add(key);
  }
  const list = Object.entries(problems);
  if (list.length) throw new Error(`Invalid nflverse data: ${list.map(([k, n]) => `${n} ${k}`).join(", ")}`);
  return { rows: kept, unidentified };
}

/** The NFL season a date falls in: from March, the season that starts that September. */
export const nflSeasonOf = (d: Date) => (d.getUTCMonth() >= 2 ? d.getUTCFullYear() : d.getUTCFullYear() - 1);

/** Regular-season games per team: 17 since 2021. */
export const regularSeasonGames = (season: number) => (season >= 2021 ? 17 : 16);

const round1 = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return r === 0 ? 0 : r;
};

/**
 * One snapshot per supported incentive. `rows` is one season's stats_player_week file, validated
 * first; only regular-season rows count. Games left = the regular season less the games the contract's
 * team has played. A player with no line in the data, or a contract team that is not an nflverse
 * code, is skipped: nothing is asserted without evidence (Elo, #340).
 */
export function reconcileNfl(
  incentives: TrackedIncentive[],
  rows: StatRow[],
  season: number,
  asOf: Date,
): { snapshots: ProgressSnapshot[]; skipped: { id: string; reason: SkipReason }[]; unidentified: number } {
  const valid = validateNflRows(rows, season);
  const reg = valid.rows.filter((r) => r.season_type === "REG");
  const teamGames = new Map<string, Set<string>>();
  for (const r of reg) {
    const s = teamGames.get(r.team) ?? new Set<string>();
    s.add(r.game_id);
    teamGames.set(r.team, s);
  }
  const throughWeek = Math.max(0, ...reg.map((r) => Number(r.week)));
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
    const mine = reg.filter((r) => r.player_id === inc.gsisId).sort((a, b) => Number(a.week) - Number(b.week));
    if (!mine.length) {
      skipped.push({ id: inc.id, reason: "player_not_in_data" });
      continue;
    }
    if (!NFL_TEAMS.has(inc.team)) {
      skipped.push({ id: inc.id, reason: "unknown_team" });
      continue;
    }
    const games: GameLine[] = mine.map((r) => ({
      date: `${season} week ${Number(r.week)}`,
      value: fields.reduce((s, f) => s + Number(r[f]), 0),
      opponent: r.opponent_team || undefined,
    }));
    // The contract names his current team, including straight after a trade, when his latest stat line
    // still shows the old club (Codex, #340).
    const team = inc.team;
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
  return { snapshots, skipped, unidentified: valid.unidentified };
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

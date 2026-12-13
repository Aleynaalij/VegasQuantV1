import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  REQUIRED_COLUMNS,
  nflSeasonOf,
  reconcileNfl,
  regularSeasonGames,
  unchanged,
  validateNflRows,
  type TrackedIncentive,
} from "../src/lib/contract-progress";
import { parseCsv, type StatRow } from "../src/lib/nfl-weekly-cards";

const AS_OF = new Date("2026-12-03T11:41:00Z");
// A full row: every required column, stats zero unless given.
const row = (o: Partial<StatRow>): StatRow =>
  ({ ...Object.fromEntries(REQUIRED_COLUMNS.map((c) => [c, "0"])), season: "2026", season_type: "REG", opponent_team: "", ...o }) as StatRow;
// KC has played weeks 1-3 (three games); BUF weeks 1-2. Player A (KC) missed week 2.
const ROWS: StatRow[] = [
  row({ player_id: "00-0000001", team: "KC", week: "1", game_id: "g1", receiving_yards: "80" }),
  row({ player_id: "00-0000001", team: "KC", week: "3", game_id: "g3", receiving_yards: "45" }),
  row({ player_id: "00-0000009", team: "KC", week: "2", game_id: "g2", receiving_yards: "10" }),
  row({ player_id: "00-0000002", team: "BUF", week: "1", game_id: "g4", def_sacks: "1.5", def_tackles_solo: "4", def_tackles_with_assist: "2", def_tackle_assists: "3" }),
  row({ player_id: "00-0000002", team: "BUF", week: "2", game_id: "g5", def_tackles_solo: "2", def_tackle_assists: "1" }),
  row({ player_id: "00-0000001", team: "KC", week: "19", game_id: "p1", season_type: "POST", receiving_yards: "200" }),
];
const inc = (o: Partial<TrackedIncentive>): TrackedIncentive => ({
  id: "i1", season: 2026, category: "receiving_yards", measure: "total", threshold: 1000, gsisId: "00-0000001", team: "KC", ...o,
});

test("totals count regular-season games only; games left use the contract team's games", () => {
  const { snapshots, skipped } = reconcileNfl([inc({})], ROWS, 2026, AS_OF);
  assert.equal(skipped.length, 0);
  const [s] = snapshots;
  assert.equal(s.stat_value, 125);
  assert.equal(s.games_played, 2);
  assert.equal(s.games_remaining, 14); // 17 less KC's three games, though he played two
  assert.equal(s.as_of, AS_OF.toISOString());
  assert.equal(s.stat_source, "nflverse");
  assert.equal(s.computed.remaining, 875);
  assert.equal(s.computed.required_per_game, 62.5);
  assert.equal(s.computed.through_week, 3);
  assert.doesNotMatch(JSON.stringify(s), /edge|lock|will (reach|chase|hit)|motivat/i);
});

test("half sacks and combined tackles (solo, with assist, assists)", () => {
  const { snapshots } = reconcileNfl(
    [
      inc({ id: "s", category: "sacks", threshold: 10, gsisId: "00-0000002", team: "BUF" }),
      inc({ id: "t", category: "tackles", threshold: 100, gsisId: "00-0000002", team: "BUF" }),
    ],
    ROWS,
    2026,
    AS_OF,
  );
  const by = Object.fromEntries(snapshots.map((s) => [s.incentive_id, s]));
  assert.equal(by.s.stat_value, 1.5);
  assert.equal(by.s.games_remaining, 15);
  // Week 1: 4 solo + 2 with assist + 3 assists; week 2: 2 + 0 + 1. Codex #340: the middle column counts.
  assert.equal(by.t.stat_value, 12);
});

test("Elo #340: a player with no line in the data is skipped, never recorded as zero", () => {
  const r = reconcileNfl([inc({ gsisId: "00-0000077", team: "BUF" })], ROWS, 2026, AS_OF);
  assert.equal(r.snapshots.length, 0);
  assert.deepEqual(r.skipped, [{ id: "i1", reason: "player_not_in_data" }]);
});

test("Elo #340: an unknown contract team is skipped, never given a full season left", () => {
  const r = reconcileNfl([inc({ team: "XX" }), inc({ id: "i2", team: "LAR" })], ROWS, 2026, AS_OF);
  assert.equal(r.snapshots.length, 0);
  assert.deepEqual(r.skipped.map((s) => s.reason), ["unknown_team", "unknown_team"]);
});

test("Codex #340: a traded player's games left follow the contract's team, not his last stat line", () => {
  const [s] = reconcileNfl([inc({ team: "BUF" })], ROWS, 2026, AS_OF).snapshots;
  assert.equal(s.computed.team, "BUF");
  assert.equal(s.games_remaining, 15);
  assert.equal(s.stat_value, 125);
  // A valid team that has not played yet has the whole season left.
  assert.equal(reconcileNfl([inc({ team: "NYJ" })], ROWS, 2026, AS_OF).snapshots[0].games_remaining, 17);
});

test("Elo #340: malformed files are refused, with counts only", () => {
  const bad = (rows: StatRow[], re: RegExp) => assert.throws(() => reconcileNfl([inc({})], rows, 2026, AS_OF), re);
  const noCol = ROWS.map(({ def_sacks, ...r }) => r as StatRow);
  bad(noCol, /1 required column\(s\) missing/);
  bad([...ROWS, row({ player_id: "00-0000003", team: "KC", week: "1", game_id: "g1", receiving_yards: "" })], /1 rows with a blank or non-numeric stat/);
  bad([...ROWS, row({ player_id: "00-0000003", team: "KC", week: "1", game_id: "g1", receiving_yards: "NA" })], /blank or non-numeric/);
  bad([...ROWS, row({ player_id: "00-0000001", team: "KC", week: "1", game_id: "g1", receiving_yards: "80" })], /1 duplicate player-game rows/);
  bad([...ROWS, row({ player_id: "00-0000003", team: "STL", week: "1", game_id: "g9" })], /1 rows with an unknown team/);
  bad([...ROWS, row({ player_id: "00-0000003", team: "KC", week: "1", game_id: "g8", season: "2025" })], /1 rows from another season/);
  bad([...ROWS, row({ player_id: "Some Name", team: "KC", week: "1", game_id: "g7" })], /1 rows with a malformed player id/);
  bad([...ROWS, row({ player_id: "00-0000003", team: "KC", week: "0", game_id: "g6" })], /1 rows with an invalid week/);
  bad([...ROWS, row({ player_id: "00-0000003", team: "KC", week: "1", game_id: "" })], /1 rows without a game id/);
  try {
    validateNflRows([...ROWS, row({ player_id: "00-0000003", team: "STL", week: "1", game_id: "g9" })], 2026);
  } catch (e) {
    assert.doesNotMatch(String(e), /00-|STL|g9/);
  }
  assert.doesNotThrow(() => validateNflRows([], 2026));
  // A blank player id (nflverse could not identify him) is left out and counted, not fatal.
  const r = reconcileNfl([inc({})], [...ROWS, row({ player_id: "", team: "KC", week: "1", game_id: "g1", receiving_yards: "9" })], 2026, AS_OF);
  assert.equal(r.unidentified, 1);
  assert.equal(r.snapshots[0].stat_value, 125);
});

test("Codex #340: appearances and per-game averages are skipped, since the feed omits stat-less games", () => {
  const { snapshots, skipped } = reconcileNfl(
    [inc({ id: "g", category: "games_played", threshold: 15 }), inc({ id: "a", measure: "per_game", threshold: 70 })],
    ROWS,
    2026,
    AS_OF,
  );
  assert.equal(snapshots.length, 0);
  assert.deepEqual(skipped.map((s) => s.reason), ["unsupported_category", "unsupported_measure"]);
});

test("unsupported categories, measures, other seasons and an empty season are skipped, not guessed", () => {
  const { snapshots, skipped } = reconcileNfl(
    [inc({ id: "c", category: "snap_pct", measure: "percentage" }), inc({ id: "m", measure: "award" }), inc({ id: "w", season: 2025 })],
    ROWS,
    2026,
    AS_OF,
  );
  assert.equal(snapshots.length, 0);
  assert.deepEqual(skipped.map((s) => s.reason), ["unsupported_category", "unsupported_measure", "wrong_season"]);
  assert.deepEqual(reconcileNfl([inc({})], [], 2026, AS_OF).skipped, [{ id: "i1", reason: "no_season_data" }]);
});

test("Codex #340: a negative season total is skipped, never recorded as zero", () => {
  const rows = [
    row({ player_id: "00-0000005", team: "KC", week: "1", game_id: "g1", rushing_yards: "-4" }),
    row({ player_id: "00-0000005", team: "KC", week: "2", game_id: "g2", rushing_yards: "2" }),
  ];
  const r = reconcileNfl([inc({ category: "rushing_yards", threshold: 100, gsisId: "00-0000005" })], rows, 2026, AS_OF);
  assert.equal(r.snapshots.length, 0);
  assert.deepEqual(r.skipped, [{ id: "i1", reason: "negative_total" }]);
});

test("seasons, schedule length and repeat detection", () => {
  assert.equal(nflSeasonOf(new Date("2027-01-15T00:00:00Z")), 2026);
  assert.equal(nflSeasonOf(new Date("2026-09-10T00:00:00Z")), 2026);
  assert.equal(regularSeasonGames(2020), 16);
  assert.equal(regularSeasonGames(2026), 17);
  const [s] = reconcileNfl([inc({})], ROWS, 2026, AS_OF).snapshots;
  assert.equal(unchanged({ stat_value: "125", games_played: 2, games_remaining: 14 }, s), true);
  assert.equal(unchanged({ stat_value: 120, games_played: 2, games_remaining: 14 }, s), false);
  assert.equal(unchanged(undefined, s), false);
});

test("parses a real-format nflverse CSV the job reads", () => {
  const head = REQUIRED_COLUMNS.join(",");
  const vals = REQUIRED_COLUMNS.map((c) =>
    ({ player_id: "00-0000001", season: "2026", week: "1", season_type: "REG", game_id: "2026_01_KC_BUF", team: "KC", receiving_yards: '"80"' })[c] ?? "0",
  );
  const rows = parseCsv(`${head}\n${vals.join(",")}\n`);
  assert.equal(reconcileNfl([inc({})], rows, 2026, AS_OF).snapshots[0].stat_value, 80);
});

test("the workflow logs counts only and never prints ids or names", () => {
  const src = readFileSync("scripts/contract-progress/run.ts", "utf8");
  for (const m of src.matchAll(/console\.(log|error)\(([\s\S]*?)\);/g))
    assert.doesNotMatch(m[2], /gsisId|league_player_id|display_name|incentive_id|\.id\b|stat_value|\braw\b|url|\bca\b/);
});

test("Elo #340: the job connects as the least-privilege writer, never the service role, and reads each latest snapshot on its own", () => {
  const src = readFileSync("scripts/contract-progress/run.ts", "utf8");
  const sql = readFileSync("scripts/contract-progress/sql.ts", "utf8");
  assert.doesNotMatch(src, /SERVICE_ROLE|supabase-js/);
  assert.match(src, /current_user[\s\S]*contract_progress_writer/);
  assert.match(sql, /distinct on \(incentive_id\)[\s\S]*order by incentive_id, as_of desc/);
  assert.doesNotMatch(sql, /\blimit\b/i);
  const wf = readFileSync(".github/workflows/contract-progress.yml", "utf8");
  assert.doesNotMatch(wf, /SERVICE_ROLE/);
  assert.match(wf, /CONTRACT_PROGRESS_DATABASE_URL: \$\{\{ secrets\.CONTRACT_PROGRESS_DATABASE_URL \}\}/);
});

test("Elo #340: the nightly schedule stays off until it is explicitly enabled", () => {
  const wf = readFileSync(".github/workflows/contract-progress.yml", "utf8");
  assert.match(wf, /if: github\.event_name == 'workflow_dispatch' \|\| vars\.CONTRACT_PROGRESS_ENABLED == 'true'/);
});

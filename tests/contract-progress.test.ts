import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nflSeasonOf, reconcileNfl, regularSeasonGames, unchanged, type TrackedIncentive } from "../src/lib/contract-progress";
import { parseCsv, type StatRow } from "../src/lib/nfl-weekly-cards";

const AS_OF = new Date("2026-12-03T11:41:00Z");
const row = (o: Partial<StatRow>): StatRow => ({ season: "2026", season_type: "REG", ...o }) as StatRow;
// Team KC has played weeks 1-3 (three games); BUF weeks 1-2. Player A (KC) missed week 2.
const ROWS: StatRow[] = [
  row({ player_id: "00-0000001", team: "KC", week: "1", game_id: "g1", receiving_yards: "80", def_sacks: "0" }),
  row({ player_id: "00-0000001", team: "KC", week: "3", game_id: "g3", receiving_yards: "45" }),
  row({ player_id: "00-0000009", team: "KC", week: "2", game_id: "g2", receiving_yards: "10" }),
  row({ player_id: "00-0000002", team: "BUF", week: "1", game_id: "g4", def_sacks: "1.5", def_tackles_solo: "4", def_tackles_with_assist: "2", def_tackle_assists: "3" }),
  row({ player_id: "00-0000002", team: "BUF", week: "2", game_id: "g5", def_sacks: "0", def_tackles_solo: "2", def_tackle_assists: "1" }),
  row({ player_id: "00-0000001", team: "KC", week: "19", game_id: "p1", season_type: "POST", receiving_yards: "200" }),
  row({ player_id: "00-0000001", team: "KC", week: "1", game_id: "x", season: "2025", receiving_yards: "999" }),
];
const inc = (o: Partial<TrackedIncentive>): TrackedIncentive => ({
  id: "i1", season: 2026, category: "receiving_yards", measure: "total", threshold: 1000, gsisId: "00-0000001", team: "KC", ...o,
});

test("totals count regular-season games of the right season only; games left use the team's games", () => {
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

test("a player with no game yet uses the contract's team; zero is a value, not a gap", () => {
  const { snapshots } = reconcileNfl([inc({ gsisId: "00-0000077", team: "BUF" })], ROWS, 2026, AS_OF);
  assert.equal(snapshots[0].stat_value, 0);
  assert.equal(snapshots[0].games_played, 0);
  assert.equal(snapshots[0].games_remaining, 15);
});

test("unsupported categories, measures, other seasons and an empty season are skipped, not guessed", () => {
  const { snapshots, skipped } = reconcileNfl(
    [
      inc({ id: "c", category: "snap_pct", measure: "percentage" }),
      inc({ id: "m", measure: "award" }),
      inc({ id: "w", season: 2025 }),
    ],
    ROWS,
    2026,
    AS_OF,
  );
  assert.equal(snapshots.length, 0);
  assert.deepEqual(skipped.map((s) => s.reason), ["unsupported_category", "unsupported_measure", "wrong_season"]);
  assert.deepEqual(reconcileNfl([inc({})], [], 2026, AS_OF).skipped, [{ id: "i1", reason: "no_season_data" }]);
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

test("parses the real nflverse header the job reads", () => {
  const head = "player_id,season,week,season_type,game_id,team,receiving_yards,def_sacks,def_tackles_solo,def_tackle_assists,def_interceptions\n";
  const rows = parseCsv(head + "00-0000001,2026,1,REG,g1,KC,\"80\",0,0,0,0\n");
  assert.equal(reconcileNfl([inc({})], rows, 2026, AS_OF).snapshots[0].stat_value, 80);
});

test("the workflow logs counts only and never prints ids or names", () => {
  const src = readFileSync("scripts/contract-progress/run.ts", "utf8");
  for (const m of src.matchAll(/console\.(log|error)\(([\s\S]*?)\);/g))
    assert.doesNotMatch(m[2], /gsisId|league_player_id|display_name|incentive_id|\.id\b|stat_value/);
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

test("Codex #340: a traded player's games left follow the contract's team, not his last stat line", () => {
  // Player A's lines are all KC (three games played); his new contract is with BUF (two games played).
  const [s] = reconcileNfl([inc({ team: "BUF" })], ROWS, 2026, AS_OF).snapshots;
  assert.equal(s.computed.team, "BUF");
  assert.equal(s.games_remaining, 15);
  assert.equal(s.stat_value, 125);
  // A contract code the data does not use (say, a typo) falls back to his latest line.
  assert.equal(reconcileNfl([inc({ team: "XX" })], ROWS, 2026, AS_OF).snapshots[0].games_remaining, 14);
});

test("Codex #340: the job reads each incentive's latest snapshot on its own and pages the incentives", () => {
  const src = readFileSync("scripts/contract-progress/run.ts", "utf8");
  assert.match(src, /\.eq\("incentive_id", s\.incentive_id\)\s*\.order\("as_of", \{ ascending: false \}\)\s*\.limit\(1\)/);
  assert.match(src, /\.range\(from, from \+ PAGE - 1\)/);
  assert.doesNotMatch(src, /\.in\(\s*"incentive_id"/);
});

// NHL anytime goal scorer board: latest FanDuel price per skater beside his recorded season for
// tonight's team. Synthetic data. Run: node tests/sql/nhl-scorer-board.mjs
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
await db.exec(`create role anon;create role authenticated;
create table public.sports_games(id uuid primary key,sport text,provider_id text,start_time timestamptz,payload jsonb);
create table public.sports_markets(id serial,game_id uuid,observed_at timestamptz,payload jsonb);
create table public.sports_results(game_id uuid,payload jsonb);
create table public.sports_result_progress(game_id uuid primary key,status text);`);
await db.exec(
  fs.readFileSync(
    "supabase/migrations/20261208070000_nhl_scorer_board.sql",
    "utf8",
  ),
);
const team = (id, abbr) => ({ provider_id: id, abbreviation: abbr });
const G = (n) => `00000000-0000-4000-8000-0000000000e${n}`;
const game = (n, hours, away, home, season = 2027) =>
  `('${G(n)}','nhl','${n}',now()+interval '${hours} hours','${JSON.stringify({ away, home, season })}')`;
const SEA = team("1", "SEA"),
  VAN = team("2", "VAN"),
  EDM = team("3", "EDM");
await db.exec(`insert into public.sports_games values
 ${game(1, 3, SEA, VAN)}, ${game(2, 60, SEA, EDM)},
 ${game(3, -48, SEA, EDM)}, ${game(4, -24, EDM, SEA)}, ${game(5, -72, SEA, VAN, 2026)}, ${game(6, -96, VAN, EDM)}, ${game(7, -12, SEA, EDM)};`);
const p = (player, side, goals, played = true) => ({
  player,
  side,
  goals,
  played,
  seconds: 1080,
  athlete_id: player.length + "",
});
await db.exec(`insert into public.sports_results values
 ('${G(3)}','${JSON.stringify({ players: [p("Sample Wing", "away", 2), p("Sample Center", "away", 0), p("Edm Guy", "home", 1)] })}'),
 ('${G(4)}','${JSON.stringify({ players: [p("Sample Wing", "home", 0), p("Sample Center", "home", 1), p("Sample Center", "home", 0, false)] })}'),
 ('${G(5)}','${JSON.stringify({ players: [p("Sample Wing", "away", 3)] })}'),
 ('${G(6)}','${JSON.stringify({ players: [p("Sample Wing", "home", 1)] })}'),
 ('${G(7)}','${JSON.stringify({ players: [p("Sample Wing", "away", 4)] })}');`);
// Game 7's final was later disputed: its row stays, its progress is CONFLICT, and it does not count.
await db.exec(`insert into public.sports_result_progress values
 ('${G(3)}','FINAL'),('${G(4)}','FINAL'),('${G(5)}','FINAL'),('${G(6)}','FINAL'),('${G(7)}','CONFLICT');`);
const m = (
  g,
  player,
  odds,
  mins,
  market = "player_goal_scorer_anytime",
  book = "FanDuel",
) =>
  `('${G(g)}',now()-interval '${mins} minutes','${JSON.stringify({ market, book, player, odds })}')`;
await db.exec(`insert into public.sports_markets(game_id,observed_at,payload) values
 ${m(1, "Sample Wing", 200, 60)}, ${m(1, "Sample Wing", 165, 5)}, ${m(1, "Sample Center", 320, 5)},
 ${m(1, "Sample Wing", 150, 1, "player_goals")}, ${m(1, "Sample Wing", 100, 1, "player_goal_scorer_anytime", "DraftKings")},
 ${m(1, "New Callup", 450, 5)}, ${m(2, "Sample Wing", 170, 5)};`);
const rows = (await db.query(`select public.nhl_scorer_board(36) r`)).rows[0].r;
// Next 36 hours only; latest FanDuel anytime price; other markets and books ignored.
assert.deepEqual(
  rows.map((r) => [
    r.player,
    r.odds,
    r.team_abbr,
    r.gp,
    r.scored,
    r.goals,
    r.l10_gp,
    r.l10_scored,
  ]),
  [
    ["Sample Wing", 165, "SEA", 2, 1, 2, 2, 1], // last season, his VAN-era game and a disputed final do not count
    ["Sample Center", 320, "SEA", 2, 1, 1, 2, 1], // a game he did not play does not count
    ["New Callup", 450, null, 0, 0, 0, 0, 0],
  ],
);
assert.equal(
  (await db.query(`select jsonb_array_length(public.nhl_scorer_board(72)) n`))
    .rows[0].n,
  4,
);
assert.equal(
  (
    await db.query(
      `select has_function_privilege('anon','public.nhl_scorer_board(integer)','execute') a`,
    )
  ).rows[0].a,
  true,
);
console.log("nhl-scorer-board: ok");

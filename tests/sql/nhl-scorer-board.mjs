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

// Keep provider timestamps unchanged across successful pulls. Receipt order alone determines membership.
await db.exec(`
 create role service_role;
 create schema private;
 create function private.has_membership() returns boolean language sql as $$select true$$;
 create function private.age_member_allowed() returns boolean language sql as $$select true$$;
 alter table public.sports_markets add column fingerprint text unique;
 alter table public.sports_markets add column expires_at timestamptz;
 create function private.ingest_sports(p jsonb) returns jsonb language plpgsql as $$
 begin
   if p->>'test_fail'='true' then raise exception 'fixture ingest failure'; end if;
   insert into public.sports_markets(game_id,observed_at,expires_at,fingerprint,payload)
   select (q->>'game_id')::uuid,(q->>'observed_at')::timestamptz,(q->>'expires_at')::timestamptz,
          encode(sha256(convert_to((q-'id'-'source')::text,'UTF8')),'hex'),q
   from jsonb_array_elements(p->'markets') q on conflict (fingerprint) do nothing;
   return '{}'::jsonb;
 end $$;
`);
await db.exec(
  fs.readFileSync(
    "supabase/migrations/20261210211000_nhl_scorer_snapshots.sql",
    "utf8",
  ),
);
const observed = "2026-12-10T14:55:00Z";
const market = (player) => ({
  game_id: G(1),
  market: "player_goal_scorer_anytime",
  book: "FanDuel",
  player,
  odds: 145,
  observed_at: observed,
  expires_at: "2026-12-10T15:25:00Z",
});
const pull = (minute, markets, test_fail = false) =>
  db.query("select public.ingest_nhl_scorer_snapshot($1,$2)", [
    G(1),
    {
      sport: "nhl",
      source: { retrieved_at: `2026-12-10T15:${minute}:00Z` },
      markets,
      test_fail,
    },
  ]);
const board = async () =>
  (await db.query("select public.nhl_scorer_board(36) r")).rows[0].r;
const currentNames = async () =>
  (await board())
    .filter((r) => r.in_latest_snapshot)
    .map((r) => r.player)
    .sort();
const x = market("Sample Wing"),
  y = market("Sample Center");
assert.deepEqual(await currentNames(), []);
await pull("00", [x, y]);
assert.deepEqual(await currentNames(), ["Sample Center", "Sample Wing"]);
await pull("10", [x]);
assert.deepEqual(await currentNames(), ["Sample Wing"]);
assert.equal((await board()).find((r) => r.player === "Sample Center").gp, 2);
await assert.rejects(pull("11", [], true), /fixture ingest failure/);
assert.deepEqual(await currentNames(), ["Sample Wing"]);
await pull("09", [x, y]);
assert.deepEqual(await currentNames(), ["Sample Wing"]);
await pull("12", []);
assert.deepEqual(await currentNames(), []);
await pull("13", [x, y]);
assert.deepEqual(await currentNames(), ["Sample Center", "Sample Wing"]);
assert.equal(
  (
    await db.query(
      "select has_function_privilege('authenticated','public.ingest_nhl_scorer_snapshot(uuid,jsonb)','execute') a",
    )
  ).rows[0].a,
  false,
);
console.log(
  "nhl-scorer-snapshots: withdrawal, empty, recovery, failure, ordering and privileges passed",
);

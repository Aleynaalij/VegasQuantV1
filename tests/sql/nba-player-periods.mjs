// NBA per-quarter lines: recorded only when every player's periods add up to his recorded box
// score. Run: node tests/sql/nba-player-periods.mjs
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;
create function private.age_member_allowed()returns boolean language sql as $$select true$$;
create function private.immutable()returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
create table public.nba_games(id uuid primary key,provider_id text unique,away_team text,home_team text,tipoff timestamptz);
create table public.nba_game_results(game_id uuid primary key references public.nba_games(id));
create table public.nba_player_results(game_id uuid,athlete_id text,played boolean not null,points integer not null,rebounds integer not null,assists integer not null,primary key(game_id,athlete_id));`);
await db.exec(
  fs.readFileSync(
    "supabase/migrations/20261207220000_nba_player_periods.sql",
    "utf8",
  ),
);
const G = (n) => `00000000-0000-4000-8000-0000000000b${n}`;
await db.exec(`insert into public.nba_games values
 ('${G(1)}','1','Boston Celtics','New York Knicks',now()-interval '2 days'),
 ('${G(2)}','2','Miami Heat','Boston Celtics',now()-interval '1 day'),
 ('${G(3)}','3','Miami Heat','New York Knicks',now()+interval '1 day');
insert into public.nba_game_results values('${G(1)}'),('${G(2)}');
insert into public.nba_player_results values
 ('${G(1)}','1',true,30,4,6),('${G(1)}','2',true,10,12,1),('${G(1)}','3',false,0,0,0),
 ('${G(2)}','1',true,22,5,5);`);
const rec = async (p) =>
  (
    await db.query(`select private.record_nba_player_periods($1::jsonb) r`, [
      JSON.stringify(p),
    ])
  ).rows[0].r;
const q = (period, points, rebounds, assists) => ({
  period,
  points,
  rebounds,
  assists,
});
const four = (lines) => lines.map((l, i) => q(i + 1, ...l));
const guard = {
  athlete_id: "1",
  periods: four([
    [10, 1, 2],
    [8, 1, 1],
    [7, 2, 2],
    [5, 0, 1],
  ]),
};
const center = {
  athlete_id: "2",
  periods: four([
    [2, 4, 0],
    [4, 3, 1],
    [0, 2, 0],
    [4, 3, 0],
  ]),
};
const bench = { athlete_id: "3", periods: [] };
const game1 = (players, periods = 4) => ({
  provider_id: "1",
  periods,
  players,
});

assert.equal(
  (await rec({ provider_id: "9", periods: 4, players: [] })).status,
  "UNKNOWN_GAME",
);
assert.equal(
  (await rec({ provider_id: "3", periods: 4, players: [] })).status,
  "PENDING",
);
// Wrong sums, a missing player, a missing quarter, a repeated quarter, junk values, a bench player
// with a point, and an unreadable period count are each refused as a whole game.
const off = {
  ...guard,
  periods: four([
    [10, 1, 2],
    [8, 1, 1],
    [7, 2, 2],
    [4, 0, 1],
  ]),
};
assert.deepEqual(await rec(game1([off, center, bench])), {
  status: "MISMATCH",
  players: 1,
});
assert.equal((await rec(game1([guard, center]))).status, "MISMATCH");
assert.equal(
  (
    await rec(
      game1([{ ...guard, periods: guard.periods.slice(0, 3) }, center, bench]),
    )
  ).status,
  "MISMATCH",
);
const repeated = {
  ...guard,
  periods: [q(1, 10, 1, 2), q(1, 8, 1, 1), q(3, 7, 2, 2), q(4, 5, 0, 1)],
};
assert.equal((await rec(game1([repeated, center, bench]))).status, "MISMATCH");
const junk = {
  ...guard,
  periods: [
    ...guard.periods.slice(0, 3),
    { period: 4, points: "5x", rebounds: 0, assists: 1 },
  ],
};
assert.equal((await rec(game1([junk, center, bench]))).status, "MISMATCH");
assert.equal(
  (
    await rec(
      game1([
        guard,
        center,
        {
          athlete_id: "3",
          periods: four([
            [1, 0, 0],
            [0, 0, 0],
            [0, 0, 0],
            [0, 0, 0],
          ]),
        },
      ]),
    )
  ).status,
  "MISMATCH",
);
assert.equal((await rec(game1([guard, center, bench], 3))).status, "MISMATCH");
assert.equal((await rec(game1([guard, center, bench], 5))).status, "MISMATCH"); // says overtime, lines have four
// A failed game waits 12 hours before the backfill offers it again.
assert.deepEqual(
  (
    await db.query(
      `select provider_id from private.nba_player_periods_missing(30)`,
    )
  ).rows.map((r) => r.provider_id),
  ["2"],
);
assert.equal(
  (await db.query(`select count(*)::int n from public.nba_player_periods`))
    .rows[0].n,
  0,
);

// Lines that add up are recorded: four rows for each player who played, none for the bench.
assert.deepEqual(await rec(game1([guard, center, bench])), {
  status: "RECORDED",
  rows: 8,
});
assert.equal((await rec(game1([]))).status, "RECORDED");
assert.deepEqual(
  (
    await db.query(
      `select period, points, rebounds, assists from public.nba_player_periods where athlete_id='1' order by period`,
    )
  ).rows,
  [
    { period: 1, points: 10, rebounds: 1, assists: 2 },
    { period: 2, points: 8, rebounds: 1, assists: 1 },
    { period: 3, points: 7, rebounds: 2, assists: 2 },
    { period: 4, points: 5, rebounds: 0, assists: 1 },
  ],
);
await assert.rejects(
  db.exec(`update public.nba_player_periods set points=0`),
  /immutable/,
);
await assert.rejects(
  db.exec(`delete from public.nba_player_periods`),
  /immutable/,
);
assert.equal(
  (await db.query(`select count(*)::int n from private.nba_period_checks`))
    .rows[0].n,
  0,
);

// Overtime: a fifth period is kept.
const ot = {
  provider_id: "2",
  periods: 5,
  players: [
    {
      athlete_id: "1",
      periods: [
        q(1, 5, 1, 1),
        q(2, 5, 1, 1),
        q(3, 5, 1, 1),
        q(4, 5, 1, 1),
        q(5, 2, 1, 1),
      ],
    },
  ],
};
assert.deepEqual(await rec(ot), { status: "RECORDED", rows: 5 });
assert.equal(
  (
    await db.query(
      `select count(*)::int n from private.nba_player_periods_missing(30)`,
    )
  ).rows[0].n,
  0,
);

// Only the service role may record or list; readers see the table like the box score.
const grants = (
  await db.query(`select has_function_privilege('anon','public.record_nba_player_periods(jsonb)','execute') a,
   has_function_privilege('authenticated','public.nba_player_periods_missing(integer)','execute') b,
   has_function_privilege('service_role','public.record_nba_player_periods(jsonb)','execute') c,
   has_table_privilege('anon','public.nba_player_periods','select') d,
   has_table_privilege('anon','public.nba_player_periods','insert') e`)
).rows[0];
assert.deepEqual(grants, { a: false, b: false, c: true, d: true, e: false });
console.log("nba-player-periods: ok");

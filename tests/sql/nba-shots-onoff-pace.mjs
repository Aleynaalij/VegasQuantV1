// NBA shot charts, on/off and team box: each part recorded only when it agrees with the recorded
// box score. Synthetic game, not real stats. Run: node tests/sql/nba-shots-onoff-pace.mjs
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;
create function private.age_member_allowed()returns boolean language sql as $$select true$$;
create function private.immutable()returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
create table public.nba_games(id uuid primary key,provider_id text unique,away_team text,home_team text,tipoff timestamptz);
create table public.nba_game_results(game_id uuid primary key references public.nba_games(id),away_score int,home_score int,overtime boolean);
create table public.nba_player_results(game_id uuid,athlete_id text,side text,played boolean not null,minutes int,points int,threes int not null,primary key(game_id,athlete_id));
create table public.nba_player_shooting(game_id uuid,athlete_id text,fgm int,fga int,ftm int,fta int,primary key(game_id,athlete_id));
create table public.nba_player_three_attempts(game_id uuid,athlete_id text,attempts int,primary key(game_id,athlete_id));`);
await db.exec(
  fs.readFileSync(
    "supabase/migrations/20261208030000_nba_shots_onoff_pace.sql",
    "utf8",
  ),
);
const G = (n) => `00000000-0000-4000-8000-0000000000c${n}`;
// Game 1: five starters a side play all 48 minutes; away scores 10, home 6. Player a1 takes every
// away shot, h1 every home shot. a6 did not play.
const away = ["a1", "a2", "a3", "a4", "a5"].map((x, i) => x.replace("a", "1"));
const home = ["2", "3", "4", "5", "6"].map((x) => "2" + x);
await db.exec(`insert into public.nba_games values('${G(1)}','1','Away','Home',now()-interval '2 days'),('${G(2)}','2','Away','Home',now()-interval '1 day'),('${G(3)}','3','Away','Home',now()+interval '1 day');
insert into public.nba_game_results values('${G(1)}',10,6,false),('${G(2)}',100,90,true);
insert into public.nba_player_results values
 ${away.map((id, i) => `('${G(1)}','${id}','away',true,48,${i ? 0 : 10},${i ? 0 : 2})`).join(",")},
 ${home.map((id, i) => `('${G(1)}','${id}','home',true,48,${i ? 0 : 6},0)`).join(",")},
 ('${G(1)}','16','away',false,null,0,0),
 ('${G(2)}','11','away',true,50,0,0);
insert into public.nba_player_shooting select game_id, athlete_id,
 case athlete_id when '11' then 4 when '22' then 3 else 0 end, case athlete_id when '11' then 6 when '22' then 4 else 0 end, 0, 0
 from public.nba_player_results where game_id='${G(1)}' and played;
insert into public.nba_player_three_attempts select game_id, athlete_id, case athlete_id when '11' then 3 else 0 end
 from public.nba_player_results where game_id='${G(1)}' and played;`);
const rec = async (p) =>
  (
    await db.query(`select private.record_nba_game_detail($1::jsonb) r`, [
      JSON.stringify(p),
    ])
  ).rows[0].r;
const shot = (seq, athlete_id, made, three, x = 25, y = 5) => ({
  seq,
  athlete_id,
  period: 1 + (seq % 4),
  x,
  y,
  made,
  three,
});
// a1: 6 attempts, 4 made, 3 threes attempted, 2 made (2*2 + 2*3 = 10). h1: 4 attempts, 3 made twos.
const shots = [
  shot(1, "11", true, true, 3, 20),
  shot(2, "11", true, true),
  shot(3, "11", false, true, null, null),
  shot(4, "11", true, false),
  shot(5, "11", true, false),
  shot(6, "11", false, false),
  shot(7, "22", true, false),
  shot(8, "22", true, false),
  shot(9, "22", true, false),
  shot(10, "22", false, false),
];
const onoff = [
  ...away.map((id) => ({
    athlete_id: id,
    seconds: 2880,
    team_pts: 10,
    opp_pts: 6,
  })),
  ...home.map((id) => ({
    athlete_id: id,
    seconds: 2880,
    team_pts: 6,
    opp_pts: 10,
  })),
];
const teams = [
  { side: "away", fga: 6, fta: 0, oreb: 2, tov: 5 },
  { side: "home", fga: 4, fta: 0, oreb: 1, tov: 7 },
];
const game = (o = {}) => ({
  provider_id: "1",
  periods: 4,
  shots,
  onoff,
  teams,
  ...o,
});

assert.equal((await rec({ provider_id: "9" })).status, "UNKNOWN_GAME");
assert.equal((await rec({ provider_id: "3" })).status, "PENDING");
assert.equal((await rec(game({ periods: 5 }))).status, "MISMATCH"); // overtime disagrees

// Each part is refused on its own (the other parts absent): a missing make, a minute too many,
// team attempts off, a duplicate sequence, a shot by the bench player, a half coordinate, a
// coordinate off the court, sides not adding up, a missing player, the bench player on court.
const none = { shots: null, onoff: null, teams: null };
const r1 = await rec(game({ ...none, shots: shots.slice(0, 9) }));
assert.deepEqual(r1, {
  status: "PARTIAL",
  shots: "MISMATCH",
  onoff: "MISSING",
  teams: "MISSING",
});
for (const [part, bad] of [
  ["shots", [...shots.slice(0, 9), { ...shots[9], seq: 1 }]],
  ["shots", [...shots, shot(11, "16", false, false)]],
  ["shots", [{ ...shots[0], y: null }, ...shots.slice(1)]],
  ["shots", [{ ...shots[0], x: 51 }, ...shots.slice(1)]],
  ["onoff", onoff.map((o, i) => (i ? o : { ...o, seconds: 2880 + 61 }))],
  ["onoff", onoff.map((o, i) => (i ? o : { ...o, team_pts: 9 }))],
  ["onoff", onoff.slice(1)],
  [
    "onoff",
    [...onoff, { athlete_id: "16", seconds: 30, team_pts: 0, opp_pts: 0 }],
  ],
  ["teams", [{ ...teams[0], fga: 7 }, teams[1]]],
  ["teams", [teams[0], teams[0]]],
]) {
  const r = await rec(game({ ...none, [part]: bad }));
  assert.equal(
    r[part],
    "MISMATCH",
    `${part} ${JSON.stringify(bad).slice(0, 60)}`,
  );
}
assert.equal(
  (
    await db.query(
      `select (select count(*) from public.nba_shots)+(select count(*) from public.nba_player_onoff)+(select count(*) from public.nba_team_box) n`,
    )
  ).rows[0].n,
  0,
);
// A failed game waits 12 hours.
assert.deepEqual(
  (
    await db.query(
      `select provider_id from private.nba_game_detail_missing(30)`,
    )
  ).rows.map((r) => r.provider_id),
  ["2"],
);

// Within a minute is fine, and the right lines record all three parts.
const ok = await rec(
  game({
    onoff: onoff.map((o, i) =>
      i === 0
        ? { ...o, seconds: 2880 + 40 }
        : i === 1
          ? { ...o, seconds: 2880 - 40 }
          : o,
    ),
  }),
);
assert.deepEqual(ok, {
  status: "RECORDED",
  shots: "RECORDED",
  onoff: "RECORDED",
  teams: "RECORDED",
});
const n = (
  await db.query(`select (select count(*)::int from public.nba_shots) s,(select count(*)::int from public.nba_player_onoff) o,(select count(*)::int from public.nba_team_box) t,
 (select count(*)::int from public.nba_shots where x is null) nx, (select count(*)::int from private.nba_detail_checks) c`)
).rows[0];
assert.deepEqual(n, { s: 10, o: 10, t: 2, nx: 1, c: 0 });
assert.equal((await rec(game())).status, "RECORDED"); // idempotent
await assert.rejects(
  db.exec(`update public.nba_shots set made=false`),
  /immutable/,
);
await assert.rejects(db.exec(`delete from public.nba_team_box`), /immutable/);

// Game 2 has no shooting recorded yet: shots and team box wait, on/off is checked on its own.
const r2 = await rec({
  provider_id: "2",
  periods: 5,
  shots: [],
  onoff: [{ athlete_id: "11", seconds: 3000, team_pts: 100, opp_pts: 90 }],
  teams,
});
assert.equal(r2.shots, "PENDING");
assert.equal(r2.teams, "PENDING");
assert.equal(r2.onoff, "MISMATCH"); // one player cannot be five a side

const grants = (
  await db.query(`select has_function_privilege('anon','public.record_nba_game_detail(jsonb)','execute') a,
 has_function_privilege('authenticated','public.nba_game_detail_missing(integer)','execute') b,
 has_function_privilege('service_role','public.record_nba_game_detail(jsonb)','execute') c,
 has_table_privilege('anon','public.nba_shots','select') d, has_table_privilege('anon','public.nba_player_onoff','insert') e`)
).rows[0];
assert.deepEqual(grants, { a: false, b: false, c: true, d: true, e: false });
console.log("nba-shots-onoff-pace: ok");

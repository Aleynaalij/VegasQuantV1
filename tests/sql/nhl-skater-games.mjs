// NHL skater box scores from stored ESPN summaries, and the projection inputs read from them.
// Synthetic data. Run: node tests/sql/nhl-skater-games.mjs
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role;
create schema private;
create table private.member(ok boolean);insert into private.member values(true);
create function private.has_membership() returns boolean language sql as $$select ok from private.member$$;
create function private.age_member_allowed() returns boolean language sql as $$select true$$;
create table public.sports_games(id uuid primary key,sport text,provider_id text,start_time timestamptz,payload jsonb);
create table private.sports_sources(id uuid primary key,body text);
create table public.sports_results(game_id uuid primary key,source_id uuid,payload jsonb);
create table public.sports_result_progress(game_id uuid primary key,status text);`);
const sql = (f) => fs.readFileSync(f, "utf8");
const G = (n) => `00000000-0000-4000-8000-0000000000a${n}`;
const S = (n) => `00000000-0000-4000-8000-0000000000b${n}`;
const team = (id) => ({ provider_id: id });
const game = (n, hours, away, home, sport = "nhl", season = 2027) =>
  `('${G(n)}','${sport}','${n}',now()+interval '${hours} hours','${JSON.stringify({ away: team(away), home: team(home), season })}')`;
await db.exec(`insert into public.sports_games values
 ${game(1, -72, "1", "2")}, ${game(2, -48, "2", "1")}, ${game(3, -24, "1", "3")}, ${game(4, 5, "1", "2")},
 ${game(5, -30, "8", "9", "ncaab")}, ${game(6, 100, "1", "3")};`);
const KEYS = [
  "blockedShots",
  "timeOnIce",
  "powerPlayTimeOnIce",
  "goals",
  "assists",
  "shotsTotal",
];
const ath = (id, name, toi, pp, goals, shots) => ({
  athlete: { id, displayName: name },
  stats: ["0", toi, pp, String(goals), "0", String(shots)],
});
const box = (teams) => ({
  boxscore: {
    players: teams.map(([id, fw, d]) => ({
      team: { id },
      statistics: [
        { name: "forwards", keys: KEYS, athletes: fw },
        { name: "defenses", keys: KEYS, athletes: d },
        {
          name: "goalies",
          keys: ["saves"],
          athletes: [
            { athlete: { id: "99", displayName: "Net Minder" }, stats: ["30"] },
          ],
        },
      ],
    })),
  },
});
const body1 = box([
  [
    "1",
    [
      ath("10", "Sample Wing", "18:00", "3:00", 1, 4),
      { athlete: { id: "11", displayName: "Scratched Guy" }, stats: [] },
    ],
    [ath("20", "Sample Dman", "22:30", "0:00", 0, 2)],
  ],
  ["2", [ath("30", "Other Wing", "15:00", "0:00", 2, 3)], []],
]);
const body2 = box([
  [
    "1",
    [
      ath("10", "Sample Wing", "20:00", "2:00", 0, 5),
      ath("12", "Bad Clock", "xx", "0:00", 0, 1),
    ],
    [ath("20", "Sample Dman", "21:00", "1:00", 1, 1)],
  ],
  ["2", [ath("30", "Other Wing", "16:00", "0:00", 0, 2)], []],
]);
// Game 3 is recorded but later disputed (CONFLICT): its rows are stored, its stats do not count.
const body3 = box([
  ["1", [ath("10", "Sample Wing", "19:00", "2:00", 3, 9)], []],
  ["3", [ath("40", "Third Team", "17:00", "0:00", 0, 1)], []],
]);
await db.exec(`insert into private.sports_sources values
 ('${S(1)}','${JSON.stringify(body1)}'),('${S(2)}','${JSON.stringify(body2)}'),('${S(3)}','${JSON.stringify(body3)}'),
 ('${S(5)}','${JSON.stringify(body1)}'),('${S(6)}','not json');`);
// Game 1 is recorded before the migration (backfill); the rest arrive after it (trigger).
await db.exec(
  `insert into public.sports_results values ('${G(1)}','${S(1)}','{}');`,
);
await db.exec(sql("supabase/migrations/20261211180000_nhl_skater_games.sql"));
const count = async () =>
  (await db.query(`select count(*)::int n from public.nhl_skater_games`))
    .rows[0].n;
assert.equal(
  await count(),
  3,
  "backfill stores the three skaters who played; scratches and goalies skipped",
);
await db.exec(
  `insert into public.sports_results values ('${G(2)}','${S(2)}','{}'),('${G(3)}','${S(3)}','{}'),('${G(5)}','${S(5)}','{}');`,
);
assert.equal(
  await count(),
  3 + 3 + 2,
  "trigger adds NHL finals only; a malformed clock skips that row",
);
// A summary that is not JSON must not block recording the final.
await db.exec(
  `insert into public.sports_games values ${game(7, -6, "1", "2")};`,
);
await db.exec(
  `insert into public.sports_results values ('${G(7)}','${S(6)}','{}');`,
);
assert.equal(
  (
    await db.query(
      `select count(*)::int n from public.sports_results where game_id='${G(7)}'`,
    )
  ).rows[0].n,
  1,
);
const row = (
  await db.query(
    `select * from public.nhl_skater_games where game_id='${G(1)}' and athlete_id='10'`,
  )
).rows[0];
assert.deepEqual(
  {
    position: row.position,
    toi: row.toi,
    pp: row.pp_toi,
    shots: row.shots,
    goals: row.goals,
    team: row.team_id,
  },
  { position: "F", toi: 1080, pp: 180, shots: 4, goals: 1, team: "1" },
);
assert.equal(
  (
    await db.query(
      `select position from public.nhl_skater_games where athlete_id='20' limit 1`,
    )
  ).rows[0].position,
  "D",
);

await db.exec(
  `insert into public.sports_result_progress values ('${G(1)}','FINAL'),('${G(2)}','FINAL'),('${G(3)}','CONFLICT'),('${G(7)}','FINAL');`,
);
const inputs = (await db.query(`select public.nhl_projection_inputs(36) r`))
  .rows[0].r;
assert.deepEqual(
  inputs.games,
  [{ game_id: G(4), away: "1", home: "2" }],
  "next 36 hours only",
);
const wing = inputs.skaters.find((s) => s.athlete_id === "10");
assert.deepEqual(
  {
    gp: wing.gp,
    toi: wing.toi,
    shots: wing.shots,
    goals: wing.goals,
    l5: wing.l5_toi,
    pos: wing.position,
  },
  { gp: 2, toi: 2280, shots: 9, goals: 1, l5: 1140, pos: "F" },
  "FINAL games only: the disputed hat trick does not count",
);
assert.equal(
  inputs.skaters.length,
  3,
  "both teams' skaters; the third team is not playing",
);
assert.deepEqual(inputs.league.F, {
  toi: 1080 + 900 + 1200 + 960,
  shots: 4 + 3 + 5 + 2,
  goals: 3,
});
assert.deepEqual(inputs.league.D, { toi: 1350 + 1260, shots: 3, goals: 1 });
// Team 1 conceded 2 then 0 goals; team 2 conceded 1 then 1.
assert.deepEqual(inputs.teams["1"], { gp: 2, ga: 2 });
assert.deepEqual(inputs.teams["2"], { gp: 2, ga: 2 });

// Members only: a non-member reads nothing through RLS.
await db.exec(`update private.member set ok=false; grant usage on schema public, private to anon;
 grant select on public.sports_games, public.sports_result_progress to anon; grant execute on function private.has_membership() to anon; grant select on private.member to anon;`);
await db.exec(`set role anon`);
assert.equal(
  (await db.query(`select count(*)::int n from public.nhl_skater_games`))
    .rows[0].n,
  0,
);
assert.deepEqual(
  (await db.query(`select public.nhl_projection_inputs(36) r`)).rows[0].r
    .skaters,
  [],
);
await db.exec(`reset role`);

// Rollback removes everything it added and leaves results alone.
await db.exec(sql("supabase/rollback/20261211180000_nhl_skater_games.sql"));
assert.equal(
  (await db.query(`select to_regclass('public.nhl_skater_games') r`)).rows[0].r,
  null,
);
assert.equal(
  (await db.query(`select count(*)::int n from public.sports_results`)).rows[0]
    .n,
  5,
);
console.log("nhl-skater-games ok");

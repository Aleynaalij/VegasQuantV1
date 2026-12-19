// Competition player history: members only, verified finals only, failed reads retried at most twice.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;create schema auth;create schema cron;
grant usage on schema private to authenticated;
create function auth.uid()returns uuid language sql as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
create function private.has_membership()returns boolean language sql as $$select current_setting('app.member',true)='yes'$$;
create function private.age_member_allowed()returns boolean language sql as $$select current_setting('app.age',true)='yes'$$;
create function cron.schedule(a text,b text,c text)returns bigint language sql as $$select 1::bigint$$;
create table private.competition_days(league text,day date,games jsonb,checked_at timestamptz,primary key(league,day));`);
const iso = (h) => new Date(Date.now() - h * 3600000).toISOString();
const club = (id, name) => ({ name, provider_id: id });
const final = (event, h, home, away, hg, ag, extra = {}) => ({
  provider_id: event,
  start_time: iso(h),
  status: "STATUS_FULL_TIME",
  completed: true,
  home,
  away,
  home_score: hg,
  away_score: ag,
  ...extra,
});
const games = [
  final(
    "700001",
    48,
    club("11", "Sample Rovers"),
    club("12", "Example United"),
    2,
    1,
  ),
  final(
    "700002",
    120,
    club("13", "Mock Town"),
    club("11", "Sample Rovers"),
    0,
    0,
  ),
  final(
    "700003",
    1,
    club("11", "Sample Rovers"),
    club("13", "Mock Town"),
    1,
    0,
  ), // too recent
  final(
    "700004",
    72,
    club("12", "Example United"),
    club("13", "Mock Town"),
    3,
    3,
    {
      status: "STATUS_FINAL_PEN",
    },
  ),
];
await db.query(
  "insert into private.competition_days values ('esp.1',current_date-1,$1,now()),('fra.1',current_date-1,$2,now())",
  [
    JSON.stringify(games),
    JSON.stringify([
      final("800001", 30, club("11", "Other"), club("14", "Else"), 1, 0),
    ]),
  ],
);
await db.exec(
  readFileSync(
    "supabase/migrations/20261219160000_competition_player_form.sql",
    "utf8",
  ),
);

const missing = async () =>
  (await db.query("select public.competition_form_missing(25) r")).rows[0].r;
assert.deepEqual(
  (await missing()).map((x) => x.league + ":" + x.event),
  ["esp.1:700001", "esp.1:700002", "fra.1:800001"],
  "only regulation finals older than 90 minutes, newest first per league",
);
const players = (home, away) =>
  Array.from({ length: 22 }, (_, i) => ({
    id: String(9000 + i),
    name: "Player " + i,
    club: i < 11 ? home : away,
    start: true,
    goals: 0,
    assists: 0,
    shots: 0,
    minutes: 90,
    estimated: false,
  }));
const row = (over = {}) => ({
  league: "esp.1",
  event: "700001",
  kickoff: games[0].start_time,
  homeId: "11",
  awayId: "12",
  hg: 2,
  ag: 1,
  players: players("11", "12"),
  ...over,
});
const save = async (batch) =>
  (
    await db.query("select public.competition_form_save($1::jsonb) n", [
      JSON.stringify(batch),
    ])
  ).rows[0].n;

// A summary that disagrees with the stored result is not saved, and counts as an attempt.
assert.equal(await save([row({ hg: 3 })]), 0);
assert.ok(
  !(await missing()).some((x) => x.league === "esp.1" && x.event === "700001"),
  "a rejected summary waits twelve hours instead of being re-read every run",
);
assert.equal(await save([row({ awayId: "13" })]), 0);
assert.equal(await save([row({ league: "fra.1" })]), 0);
// A later summary that does agree still fills the record.
assert.equal(await save([row()]), 1);
assert.equal(await save([row()]), 0, "a verified record is never replaced");

// A failed read is recorded without players and retried only after 12 hours, at most three tries.
assert.equal(
  await save([{ league: "esp.1", event: "700002", players: null }]),
  0,
);
assert.deepEqual(
  (await missing()).map((x) => x.event),
  ["800001"],
);
await db.exec(
  "update private.competition_appearances set checked_at=now()-interval '13 hours' where event='700002'",
);
assert.deepEqual(
  (await missing()).map((x) => x.event),
  ["700002", "800001"],
);
await save([{ league: "esp.1", event: "700002", players: null }]);
await db.exec(
  "update private.competition_appearances set checked_at=now()-interval '13 hours' where event='700002'",
);
await save([{ league: "esp.1", event: "700002", players: null }]);
await db.exec(
  "update private.competition_appearances set checked_at=now()-interval '13 hours' where event='700002'",
);
assert.deepEqual(
  (await missing()).map((x) => x.event),
  ["800001"],
  "three attempts at most",
);
await assert.rejects(
  save([{ league: "eng.1", event: "700009", players: null }]),
  "registered leagues only",
);

// Members with a verified age only; both clubs, newest first, players split by club.
const read = (l, h, a) =>
  db.query("select public.competition_player_form($1,$2,$3) r", [l, h, a]);
await db.exec("set role authenticated");
await assert.rejects(read("esp.1", "11", "12"));
await db.exec(
  "select set_config('app.uid','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',false);select set_config('app.member','yes',false)",
);
await assert.rejects(read("esp.1", "11", "12"), "age verification required");
await db.exec("select set_config('app.age','yes',false)");
await assert.rejects(read("eng.1", "11", "12"));
await assert.rejects(read("esp.1", "11", "11"));
await assert.rejects(read("esp.1", "1;", "12"));
const log = (await read("esp.1", "11", "12")).rows[0].r;
assert.deepEqual(
  log.map((g) => [g.club, g.event, g.opponent, g.players?.length ?? null]),
  [
    ["11", "700001", "Example United", 11],
    ["12", "700001", "Sample Rovers", 11],
    ["11", "700002", "Mock Town", null],
  ],
);
assert.ok(log[0].players.every((p) => p.club === "11" && p.name));
await assert.rejects(db.query("select * from private.competition_appearances"));
await assert.rejects(db.query("select public.competition_form_missing(25)"));
await db.exec("reset role");
console.log("competition player form: ok");

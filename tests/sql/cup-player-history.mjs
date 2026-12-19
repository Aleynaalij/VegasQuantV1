// Cup and European player history: the cups' reports are read and verified like the leagues', and
// a cup fixture's history spans every stored competition, newest 30 per club, members only.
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
create table private.competition_days(league text,day date,games jsonb,checked_at timestamptz,primary key(league,day));
create table private.soccer_model_matches(espn_id text primary key,kickoff timestamptz,home text,away text);
create table private.epl_appearances(event text primary key,players jsonb);
create table public.sports_games(id text primary key,sport text,provider_id text,start_time timestamptz,payload jsonb);`);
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
// Sample Rovers (11) play in the Spanish league; Mock City (31) in the Premier League.
const rovers = club("11", "Sample Rovers");
const city = club("31", "Mock City");
const cup = [
  final("710001", 50, rovers, city, 1, 1),
  final("710002", 200, club("41", "Fixture Athletic"), rovers, 2, 3, {
    status: "STATUS_FINAL_AET",
  }),
];
await db.query(
  "insert into private.competition_days values ('uefa.champions',current_date-2,$1,now()),('esp.1',current_date-3,$2,now())",
  [
    JSON.stringify(cup),
    JSON.stringify([
      final("720001", 80, rovers, club("12", "Example United"), 0, 2),
    ]),
  ],
);
// 35 Premier League games for Mock City, all with reports except the newest.
for (let i = 0; i < 35; i++)
  await db.query(
    "insert into private.soccer_model_matches values ($1,now()-make_interval(hours=>$2),$3,$4)",
    [String(730000 + i), 100 + 24 * i, "Mock City", "Opponent " + i],
  );
const players = (club, n = 11) =>
  Array.from({ length: n }, (_, i) => ({
    id: String(9000 + Number(club) * 100 + i),
    club,
    start: true,
    goals: 0,
    assists: 0,
    shots: 0,
    minutes: 90,
    estimated: false,
  }));
for (let i = 1; i < 35; i++)
  await db.query("insert into private.epl_appearances values ($1,$2)", [
    String(730000 + i),
    JSON.stringify([...players("31"), ...players("77")]),
  ]);
// A Premier League final the history has not caught up with: returned as a gap.
await db.query(
  "insert into public.sports_games values ('g1','soccer','740001',now()-interval '30 hours',$1)",
  [
    JSON.stringify({
      completed: "true",
      status: "STATUS_FULL_TIME",
      home: club("31", "Mock City"),
      away: club("55", "Late Town"),
    }),
  ],
);

for (const f of [
  "20261219160000_competition_player_form.sql",
  "20261219220000_cup_player_history.sql",
])
  await db.exec(readFileSync("supabase/migrations/" + f, "utf8"));

const missing = async () =>
  (await db.query("select public.competition_form_missing(25) r")).rows[0].r;
assert.deepEqual(
  (await missing()).map((x) => x.league + ":" + x.event),
  ["esp.1:720001", "uefa.champions:710001"],
  "cup reports are read too; a game settled in extra time is not",
);
const save = async (batch) =>
  (
    await db.query("select public.competition_form_save($1::jsonb) n", [
      JSON.stringify(batch),
    ])
  ).rows[0].n;
const report = {
  league: "uefa.champions",
  event: "710001",
  kickoff: cup[0].start_time,
  homeId: "11",
  awayId: "31",
  hg: 1,
  ag: 1,
  players: [...players("11"), ...players("31")].map((p, i) => ({
    ...p,
    name: "Player " + i,
  })),
};
assert.equal(
  await save([{ ...report, ag: 2 }]),
  0,
  "must agree with the result",
);
assert.equal(await save([{ ...report, event: "710002", hg: 2, ag: 3 }]), 0);
assert.equal(await save([report]), 1);
await assert.rejects(
  save([{ league: "eng.1", event: "700009", players: null }]),
  "the Premier League keeps its own history",
);

const read = (l, h, a) =>
  db.query("select public.competition_player_form($1,$2,$3) r", [l, h, a]);
await db.exec("set role authenticated");
await assert.rejects(read("uefa.champions", "11", "31"), "members only");
await db.exec(
  "select set_config('app.uid','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',false);select set_config('app.member','yes',false)",
);
await assert.rejects(read("uefa.champions", "11", "31"), "age verified only");
await db.exec("select set_config('app.age','yes',false)");
await assert.rejects(read("uefa.champions", "11", "11"));
await assert.rejects(read("eng.fa", "1;", "31"));

const log = (await read("uefa.champions", "11", "31")).rows[0].r;
const by = (c) => log.filter((g) => g.club === c);
assert.deepEqual(
  by("11").map((g) => [
    g.competition,
    g.event,
    g.opponent,
    g.players?.length ?? null,
  ]),
  [
    ["uefa.champions", "710001", "Mock City", 11],
    ["esp.1", "720001", "Example United", null],
  ],
  "every competition, newest first; the extra-time tie is left out; unread reports are gaps",
);
const cityLog = by("31");
assert.equal(cityLog.length, 30, "30 matches per club");
assert.deepEqual(
  cityLog
    .slice(0, 3)
    .map((g) => [g.competition, g.event, g.players?.length ?? null]),
  [
    ["eng.1", "740001", null],
    ["uefa.champions", "710001", 11],
    ["eng.1", "730000", null],
  ],
  "Premier League games by club name; one not yet in the history is a gap, never skipped",
);
assert.equal(cityLog[3].players.length, 11);
assert.ok(
  cityLog[3].players.every((p) => p.club === "31"),
  "own club's players only",
);

// A league fixture still reads that league alone, now labelled.
const league = (await read("esp.1", "11", "12")).rows[0].r;
assert.deepEqual(
  league.map((g) => [g.club, g.competition, g.event]),
  [
    ["11", "esp.1", "720001"],
    ["12", "esp.1", "720001"],
  ],
);
await assert.rejects(read("eng.1", "11", "31"));

// A club's first tie in a cup (FA Cup third round): no cup game names it, and no stored Premier
// League game carries its id. Its name still comes from its own match reports.
await db.exec("reset role;delete from public.sports_games");
await db.exec("set role authenticated");
const first = (await read("eng.fa", "31", "12")).rows[0].r.filter(
  (g) => g.club === "31",
);
assert.equal(first.length, 30);
assert.deepEqual(
  first
    .slice(0, 3)
    .map((g) => [g.competition, g.event, g.players?.length ?? null]),
  [
    ["uefa.champions", "710001", 11],
    ["eng.1", "730000", null],
    ["eng.1", "730001", 11],
  ],
  "Premier League history found by the name recurring in the club's own reports",
);
assert.equal(first[2].opponent, "Opponent 1");
await assert.rejects(db.query("select public.competition_form_missing(25)"));
await db.exec("reset role");
console.log("cup player history: ok");

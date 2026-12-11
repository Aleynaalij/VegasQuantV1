// NHL shots on goal: guarded patch of today's writers. Ingest, the 4-credit pull, paired Save, the
// PENDING grader and the rollback, on synthetic fixtures. Run: node tests/sql/nhl-shots-on-goal.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const db = new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;create schema auth;
grant usage on schema private,auth to anon,authenticated,service_role;
create table auth.users(id uuid primary key, deleted_at timestamptz, banned_until timestamptz, is_anonymous boolean default false);
create table auth.sessions(id uuid primary key,user_id uuid not null,not_after timestamptz);
create function auth.jwt() returns jsonb language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
create function auth.uid()returns uuid language sql as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
create function private.is_admin()returns boolean language sql as $$select current_setting('app.admin',true)='yes'$$;
create function private.has_membership()returns boolean language sql as $$select current_setting('app.member',true)='yes'$$;
create function private.age_member_allowed()returns boolean language sql as $$select current_setting('app.age',true)='yes'$$;
create function private.immutable()returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
create table public.feed_runs(provider text,status text,details jsonb,created_at timestamptz default now());
create table public.community_posts(user_id uuid,sport text,kind text,title text,body text,legs text[]);`);
// Each production migration runs in its own session, so its pg_temp helper never outlives it.
const run = async (file) => {
  await db.exec(readFileSync(file, "utf8"));
  await db.exec(
    "drop function if exists pg_temp.patch(text,text[]); drop function if exists pg_temp.patch(text,text,text[])",
  );
};
for (const m of [
  "20261031145407_multisport_backend",
  "20261031152818_multisport_publishing_access",
  "20261031180100_sports_result_retractions",
  "20261031200000_sports_book_quotes",
  "20261031175232_sports_home_lightweight",
  "20261103122858_sports_incomplete_final_pending",
  "20261204040000_member_prop_lays",
  "20261204050000_member_prop_lays_quote_time",
  "20261204060000_member_prop_lays_line_window",
  "20261204141000_multisport_member_prop_lays",
  "20261208070000_nhl_scorer_board",
  "20261208090000_ncaab_totals",
  "20261208110000_soccer_premier_league",
  "20261208140000_soccer_player_props",
  "20261210211000_nhl_scorer_snapshots",
  "20261211120000_nhl_credit_day",
])
  await run(`supabase/migrations/${m}.sql`);

const FNS = [
  "private.ingest_sports(jsonb)",
  "public.sports_reserve_credits(text,integer)",
  "private.create_member_prop_lay(text,jsonb)",
  "public.sports_grade_market(uuid)",
];
const hashes = async () =>
  Object.fromEntries(
    await Promise.all(
      FNS.map(async (f) => [
        f,
        (
          await db.query(
            "select encode(sha256(convert_to(btrim(prosrc),'UTF8')),'hex') h from pg_proc where oid=to_regprocedure($1)",
            [f],
          )
        ).rows[0].h,
      ]),
    ),
  );
// The repo's migrations rebuild exactly the bodies the migration's baseline guard expects.
const baseline = await hashes();
const migration = readFileSync(
  "supabase/migrations/20261211220000_nhl_shots_on_goal.sql",
  "utf8",
);
for (const f of FNS)
  assert.ok(migration.includes(`'${baseline[f]}'`), `baseline hash for ${f}`);

const now = Date.now(),
  at = new Date(now - 60000).toISOString();
const body = '{"fixture":true}',
  source = {
    url: "https://example.invalid/fixture",
    body,
    sha256: createHash("sha256").update(body).digest("hex"),
    retrieved_at: new Date(now).toISOString(),
  };
const src = { ...source, body: undefined };
const rpc = async (n, p) =>
  (await db.query(`select public.${n}($1) r`, [p])).rows[0].r;
const fixture = (provider_id, extra = {}) => ({
  sport: "nhl",
  provider_id,
  slug: `synthetic-${provider_id}`,
  start_time: new Date(now + 3 * 3600000).toISOString(),
  start_time_tbd: false,
  completed: false,
  away: { id: "a", provider_id: "1", name: "Away Fixture" },
  home: { id: "b", provider_id: "2", name: "Home Fixture" },
  source: src,
  ...extra,
});
await rpc("ingest_sports", {
  sport: "nhl",
  source,
  games: [fixture("501"), fixture("502", { status: "STATUS_IN_PROGRESS" })],
});
const gid = async (p) =>
  (
    await db.query("select id from public.sports_games where provider_id=$1", [
      p,
    ])
  ).rows[0].id;
const G = await gid("501"),
  LIVE = await gid("502");
const quote = (extra = {}) => ({
  game_id: G,
  sport: "nhl",
  book: "FanDuel",
  market: "player_shots_on_goal",
  period: "full_game",
  selection: "Fixture Skater",
  player: "Fixture Skater",
  athlete_id: "11",
  side: null,
  direction: "Over",
  line: 2.5,
  odds: -125,
  observed_at: at,
  expires_at: new Date(now + 25 * 60000).toISOString(),
  settlement: "skater_stats_excluding_shootout",
  settlement_note:
    "Official shots on goal; player must take the ice. Overtime counts; shootout attempts do not.",
  source: src,
  ...extra,
});
const ingest = (markets) =>
  rpc("ingest_sports", { sport: "nhl", source, markets });

// Before the migration, SOG is refused everywhere.
await assert.rejects(ingest([quote()]), /Invalid or stale/);
assert.equal(
  (await db.query("select public.sports_reserve_credits('nhl',4) b")).rows[0].b,
  false,
);

await run("supabase/migrations/20261211220000_nhl_shots_on_goal.sql");
const patched = await hashes();
for (const f of FNS) assert.notEqual(patched[f], baseline[f], `${f} patched`);
// A second run meets a changed body and stops at the baseline guard instead of patching twice.
await assert.rejects(
  db.exec(migration),
  /review the NHL shots on goal patch \(baseline\)/,
);
await db.exec(
  "rollback; drop function if exists pg_temp.patch(text,text,text[])",
);
assert.deepEqual(await hashes(), patched);

// Ingest: FanDuel over/under with a numeric line, pregame only.
const over = quote(),
  under = quote({ direction: "Under", odds: 105 });
assert.equal((await ingest([over, under])).markets_inserted, 2);
for (const bad of [
  { book: "DraftKings" },
  { direction: "Yes" },
  { line: "2.5" },
  { line: 1001 },
  { line: -0.5 },
  { player: "X", selection: "X" },
  { player: null },
  { settlement: "including_overtime_shootout" },
  { game_id: LIVE },
  { observed_at: new Date(now - 31 * 60000).toISOString() },
])
  await assert.rejects(
    ingest([quote(bad)]),
    /Invalid or stale/,
    JSON.stringify(bad),
  );
// Other sports never take SOG; the existing NHL markets are unchanged.
await assert.rejects(
  rpc("ingest_sports", { sport: "ncaab", source, markets: [quote()] }),
  /Unknown market game|Invalid/,
);
assert.equal(
  (await ingest([quote({ market: "player_goals", line: 0.5 })]))
    .markets_inserted,
  1,
);
await assert.rejects(
  ingest([quote({ market: "player_goals", direction: "Yes" })]),
  /Invalid or stale/,
);

// The scorer snapshot writer (#386) keeps its atomic membership when a pull also carries SOG.
const scorer = (player) =>
  quote({
    market: "player_goal_scorer_anytime",
    selection: player,
    player,
    direction: "Yes",
    line: null,
    odds: 240,
  });
const snap = (seconds, markets) =>
  db.query("select public.ingest_nhl_scorer_snapshot($1,$2)", [
    G,
    {
      sport: "nhl",
      source: {
        ...source,
        retrieved_at: new Date(now + seconds * 1000).toISOString(),
      },
      markets: markets.map((q) => ({
        ...q,
        source: {
          ...src,
          retrieved_at: new Date(now + seconds * 1000).toISOString(),
        },
      })),
    },
  ]);
const snapAt = new Date(now - 50000).toISOString();
await snap(1, [
  scorer("Fixture Skater"),
  quote({ observed_at: snapAt, odds: -130 }),
  quote({ observed_at: snapAt, direction: "Under", odds: 100 }),
]);
const board = (
  await db.query("select public.nhl_scorer_board(36) r")
).rows[0].r.filter((r) => r.in_latest_snapshot);
assert.deepEqual(
  board.map((r) => r.player),
  ["Fixture Skater"],
);

// Credits: one NHL pull may cost 4; the 300 cap, other sports and the account reserve hold.
const reserve = async (sport, cost) =>
  (
    await db.query("select public.sports_reserve_credits($1,$2) b", [
      sport,
      cost,
    ])
  ).rows[0].b;
await db.exec(
  "update private.sports_feed_settings set credit_day=(now() at time zone 'America/New_York')::date, daily_reserved=292 where sport='nhl'",
);
assert.equal(await reserve("nhl", 4), true);
assert.equal(await reserve("nhl", 4), true);
assert.equal(await reserve("nhl", 1), false, "300 cap unchanged");
assert.equal(await reserve("nhl", 5), false);
assert.equal(await reserve("ncaab", 4), false);
assert.equal(await reserve("soccer", 4), false);
await db.exec(
  "update private.sports_feed_settings set daily_reserved=0 where sport='nhl'",
);
await db.query(
  "select public.sports_feed_checkpoint('nhl','{\"credits_remaining\":999}'::jsonb)",
);
assert.equal(await reserve("nhl", 4), false, "account reserve");
await db.query(
  "select public.sports_feed_checkpoint('nhl','{\"credits_remaining\":5000}'::jsonb)",
);

// Save: a member, an age-verified account and a live session, from the newest FanDuel snapshot.
const who = "00000000-0000-4000-8000-000000000099",
  sid = "00000000-0000-4000-8000-000000000098";
await db.query("insert into auth.users(id) values($1)", [who]);
await db.query(
  "insert into auth.sessions values($1,$2,now()+interval '2 hours')",
  [sid, who],
);
const asMember = async () => {
  await db.exec("reset role");
  await db.query(
    "select set_config('app.uid',$1,false),set_config('request.jwt.claims',$2,false)",
    [who, JSON.stringify({ session_id: sid })],
  );
  await db.exec(
    "set app.member='yes';set app.age='yes';set role authenticated",
  );
};
const leg = {
  sport: "nhl",
  game_id: G,
  market: "player_shots_on_goal",
  player: "Fixture Skater",
  side: "over",
  line: 2.5,
};
const goalLeg = { ...leg, market: "player_goals", line: 0.5 };
const save = (legs, title = "SOG fixture") =>
  db.query("select public.create_member_prop_lay($1,$2::jsonb) id", [
    title,
    JSON.stringify(legs),
  ]);
await asMember();
const saved = (await save([leg, goalLeg])).rows[0].id;
const legs = (
  await db.query("select legs from public.member_prop_lays where id=$1", [
    saved,
  ])
).rows[0].legs;
const sog = legs.find((l) => l.market === "player_shots_on_goal");
assert.equal(sog.price, -130, "newest snapshot price");
assert.equal(sog.athlete_id, "11");
// Reopen: the member reads the saved lay back.
assert.equal(
  (
    await db.query(
      "select count(*)::int n from public.member_prop_lays where id=$1",
      [saved],
    )
  ).rows[0].n,
  1,
);
await assert.rejects(
  save([{ ...leg, line: 3.5 }, goalLeg]),
  /Both current shots-on-goal prices/,
);
await assert.rejects(
  save([leg, { ...leg, side: "under" }]),
  /one line per player and stat/,
);
// Age, membership and session gates are untouched.
await db.exec("set app.age='no'");
await assert.rejects(save([leg, goalLeg]), /Age verification/);
await db.exec("set app.age='yes';set app.member='no'");
await assert.rejects(save([leg, goalLeg]), /active membership/);
await db.exec("reset role");

// A newer one-sided snapshot, or two Overs at one provider time, blocks Save.
const later = new Date(now - 30000).toISOString();
await ingest([quote({ observed_at: later, odds: -140 })]);
await asMember();
await assert.rejects(save([leg, goalLeg]), /Both current shots-on-goal prices/);
await db.exec("reset role");
await ingest([
  quote({ observed_at: later, direction: "Under", odds: 110 }),
  quote({ observed_at: later, odds: -150 }),
]);
await asMember();
await assert.rejects(save([leg, goalLeg]), /Both current shots-on-goal prices/);
await db.exec("reset role");
// Expiry: once the newest quotes lapse, Save refuses instead of using an old price.
const fresh = new Date(now - 10000).toISOString();
await ingest([
  quote({ observed_at: fresh, odds: -120 }),
  quote({ observed_at: fresh, direction: "Under", odds: -102 }),
]);
await asMember();
assert.ok((await save([leg, goalLeg], "SOG fresh")).rows[0].id);
await db.exec("reset role");
await db.exec("alter table public.sports_markets disable trigger user");
await db.query(
  "update public.sports_markets set expires_at=now()-interval '1 second' where game_id=$1 and payload->>'market'='player_shots_on_goal'",
  [G],
);
await db.exec("alter table public.sports_markets enable trigger user");
await asMember();
await assert.rejects(
  save([leg, goalLeg], "SOG expired"),
  /Both current shots-on-goal prices|has moved/,
);
await db.exec("reset role");

// Grading: SOG stays PENDING even on a FINAL game.
const qm = (
  await db.query(
    "select id from public.sports_markets where payload->>'market'='player_shots_on_goal' limit 1",
  )
).rows[0].id;
assert.equal(await rpc("sports_grade_market", qm), "PENDING");

// Rollback: three writers return to the baseline bodies; saved lays and quotes stay; SOG stays ungraded.
const rollback = readFileSync(
  "supabase/rollback/20261211220000_nhl_shots_on_goal.sql",
  "utf8",
);
for (const f of FNS.slice(0, 3))
  assert.ok(rollback.includes(`'${patched[f]}'`), `rollback guard for ${f}`);
const quotes = (
  await db.query(
    "select count(*)::int n from public.sports_markets where payload->>'market'='player_shots_on_goal'",
  )
).rows[0].n;
await run("supabase/rollback/20261211220000_nhl_shots_on_goal.sql");
const after = await hashes();
for (const f of FNS.slice(0, 3))
  assert.equal(after[f], baseline[f], `${f} restored`);
assert.equal(after[FNS[3]], patched[FNS[3]], "grader stays defensive");
assert.equal(await rpc("sports_grade_market", qm), "PENDING");
assert.equal(
  (
    await db.query(
      "select count(*)::int n from public.sports_markets where payload->>'market'='player_shots_on_goal'",
    )
  ).rows[0].n,
  quotes,
);
assert.equal(
  (
    await db.query(
      "select count(*)::int n from public.member_prop_lays where id=$1",
      [saved],
    )
  ).rows[0].n,
  1,
);
assert.equal(await reserve("nhl", 4), false);
assert.equal(await reserve("nhl", 3), true);
await assert.rejects(
  ingest([quote({ observed_at: new Date().toISOString() })]),
  /Invalid or stale/,
);
await asMember();
await assert.rejects(save([leg, goalLeg]), /not valid/);
await db.exec("reset role");
await assert.rejects(
  db.exec(rollback),
  /review the NHL shots on goal rollback \(baseline\)/,
);
console.log(
  "PASS NHL SOG: guarded patch of today's writers, paired Save, expiry, 300 cap kept, PENDING grade, rollback keeps history",
);
await db.close();

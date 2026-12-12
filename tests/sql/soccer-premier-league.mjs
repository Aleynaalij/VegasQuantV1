// Premier League on the shared sports_* feed: three-way FanDuel match result (home/draw/away) and
// match goals totals settle on 90 minutes; NHL/NCAAB checks are unchanged; members-only reads.
// Run: node tests/sql/soccer-premier-league.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const db = new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;create schema auth;
grant usage on schema private,auth to anon,authenticated,service_role;
create table auth.users(id uuid primary key);create function auth.uid()returns uuid language sql as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
create function private.is_admin()returns boolean language sql as $$select current_setting('app.admin',true)='yes'$$;
create function private.has_membership()returns boolean language sql as $$select current_setting('app.member',true)='yes'$$;
create function private.age_member_allowed()returns boolean language sql as $$select current_setting('app.age',true)='yes'$$;
create function private.immutable()returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
create table public.feed_runs(provider text,status text,details jsonb,created_at timestamptz default now());`);
const run = (f) => db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
await run("20261031145407_multisport_backend.sql");
await run("20261031200000_sports_book_quotes.sql");
await run("20261031175232_sports_home_lightweight.sql");
await run("20261208090000_ncaab_totals.sql");

const now = Date.now(),
  at = new Date(now - 5 * 60000).toISOString();
const body = '{"fixture":true}',
  source = {
    url: "https://example.invalid/fixture",
    body,
    sha256: createHash("sha256").update(body).digest("hex"),
    retrieved_at: new Date(now).toISOString(),
  };
const src = { ...source, body: undefined };
const game = {
  sport: "soccer",
  provider_id: "901",
  slug: "awy-hom-901",
  start_time: new Date(now + 3600000).toISOString(),
  start_time_tbd: false,
  completed: false,
  status: "STATUS_SCHEDULED",
  away: { id: "soccer:espn:1", provider_id: "1", name: "Away Town" },
  home: { id: "soccer:espn:2", provider_id: "2", name: "Home United" },
  source: src,
};
const rpc = async (n, p) =>
  (await db.query(`select public.${n}($1) r`, [p])).rows[0].r;

// Before the migration soccer is not a sport at all.
await assert.rejects(
  rpc("ingest_sports", { sport: "soccer", source, games: [game] }),
  /Invalid sport batch/,
);

await run("20261208110000_soccer_premier_league.sql");
await rpc("ingest_sports", { sport: "soccer", source, games: [game] });
const id = (await db.query("select id from public.sports_games")).rows[0].id;
const base = {
  game_id: id,
  sport: "soccer",
  book: "FanDuel",
  period: "full_game",
  player: null,
  athlete_id: null,
  observed_at: at,
  expires_at: new Date(now + 25 * 60000).toISOString(),
  settlement: "regulation_90",
  settlement_note: "Result after 90 minutes plus stoppage time",
  source: src,
};
const h2h = (side, selection, odds) => ({
  ...base,
  market: "h2h",
  side,
  selection,
  direction: null,
  line: null,
  odds,
});
const total = (direction, line, odds = -110) => ({
  ...base,
  market: "totals",
  side: null,
  selection: direction,
  direction,
  line,
  odds,
});
const ingest = (markets) =>
  rpc("ingest_sports", { sport: "soccer", source, markets });

assert.equal(
  (
    await ingest([
      h2h("home", "Home United", 120),
      h2h("draw", "Draw", 240),
      h2h("away", "Away Town", 210),
      total("Over", 2.5),
      total("Under", 2.5),
    ])
  ).markets_inserted,
  5,
  "three-way result and a half-goal total are stored",
);

// Refused: a draw labelled as anything else, a team side named wrongly, quarter-goal lines,
// overtime settlement, props, and spreads.
for (const bad of [
  h2h("draw", "Home United", 240),
  h2h("home", "Draw", 120),
  total("Over", 2.25),
  { ...total("Over", 3.5), settlement: "including_overtime" },
  { ...h2h("home", "Home United", 125), settlement: "including_overtime" },
  { ...total("Over", 0.5), market: "player_goals", player: "A Striker" },
  { ...h2h("home", "Home United", 130), market: "spreads", line: -0.5 },
])
  await assert.rejects(ingest([bad]), /Invalid or stale/, JSON.stringify(bad));

// Other books: h2h and totals only.
const snap = {
  game_id: id,
  book: "DraftKings",
  market: "h2h",
  observed_at: at,
  outcomes: [
    { name: "home", price: 115 },
    { name: "draw", price: 250 },
    { name: "away", price: 220 },
  ],
};
assert.equal(
  (await rpc("ingest_sports_books", { sport: "soccer", snapshots: [snap] }))
    .book_quotes_inserted,
  1,
);
await assert.rejects(
  rpc("ingest_sports_books", {
    sport: "soccer",
    snapshots: [{ ...snap, market: "spreads" }],
  }),
  /Invalid or stale/,
);

// NHL and college keep their own rules: no draws, no soccer settlement.
const nhl = { ...game, sport: "nhl", provider_id: "77", slug: "nhl-77" };
await rpc("ingest_sports", { sport: "nhl", source, games: [nhl] });
const nhlId = (
  await db.query("select id from public.sports_games where sport='nhl'")
).rows[0].id;
await assert.rejects(
  rpc("ingest_sports", {
    sport: "nhl",
    source,
    markets: [
      {
        ...h2h("draw", "Draw", 300),
        game_id: nhlId,
        sport: "nhl",
        settlement: "including_overtime_shootout",
      },
    ],
  }),
  /Invalid or stale/,
);

// Credits: 20 a day for soccer, NHL keeps 150.
let n = 0;
while (
  (await db.query("select public.sports_reserve_credits('soccer',2) r")).rows[0]
    .r
)
  n++;
assert.equal(n, 10, "soccer stops at 20 credits");
assert.equal(
  (await db.query("select public.sports_reserve_credits('nhl',2) r")).rows[0].r,
  true,
);

// The slate: listed for everyone, markets only for age-verified members.
const home = async () =>
  (await db.query("select public.sports_home('soccer',7) r")).rows[0].r;
await db.exec("set role anon");
let page = await home();
assert.equal(page.sport, "soccer");
assert.equal(page.games.length, 1);
assert.equal(page.access, false);
assert.equal(page.markets.length, 0, "anonymous visitors see no prices");
await db.exec("reset role");
await db.exec(
  "set app.member='yes';set app.age='yes';set app.uid='00000000-0000-0000-0000-000000000001'",
);
await db.exec("set role authenticated");
page = await home();
assert.equal(page.access, true);
assert.equal(page.markets.length, 5);
await db.exec("reset role");

await db.exec("drop function pg_temp.patch(text,text[])");
await run("20261208140000_soccer_player_props.sql");
await run("20261212140000_soccer_assists.sql");
const assist = { ...snap, market: "player_assists",
  outcomes: [{ name: "over", description: "Test Player", point: 0.5, price: 215 }] };
assert.equal((await rpc("ingest_sports_books", { sport: "soccer", snapshots: [assist] })).book_quotes_inserted, 1);
await assert.rejects(rpc("ingest_sports_books", {
  sport: "soccer", snapshots: [{ ...assist, market: "player_score_or_assist" }],
}), /market|invalid/i);

// Re-running on already-patched functions fails loudly.
await run("20261212150000_soccer_propline.sql");
const combined = { ...snap, book: "FanDuel", market: "goal_or_assist",
  outcomes: [{ name: "Yes", description: "Sample Player", price: 175, event_id: "777", provider_updated_at: at }] };
const collect = (row) => rpc("ingest_sports_books", { sport: "soccer", snapshots: [row] });
const fdAssist = { ...assist, book: "FanDuel", outcomes: [{ ...assist.outcomes[0], name: "Over", provider_updated_at: at }] };
await assert.rejects(collect(fdAssist), /invalid/i);
await run("20261212160000_soccer_fanduel_assists.sql");
assert.equal((await collect(fdAssist)).book_quotes_inserted, 1);
assert.equal((await collect(fdAssist)).book_quotes_inserted, 0);
for (const change of [{provider_updated_at:null}, {provider_updated_at:new Date(now - 3600000).toISOString()}, {name:"Yes"}, {point:1}, {point:0.25}, {point:null}, {description:" "}]) {
  await assert.rejects(collect({ ...fdAssist, outcomes: [{...fdAssist.outcomes[0], ...change}] }), /invalid/i);
}
await assert.rejects(collect({ ...fdAssist, market: "player_goal_scorer_anytime" }), /invalid/i);
assert.equal((await collect({ ...fdAssist, outcomes: [] })).book_quotes_inserted, 1);
assert.equal((await collect(combined)).book_quotes_inserted, 1);
await assert.rejects(collect({ ...snap, book: "FanDuel" }), /invalid/i);
await assert.rejects(collect({ ...combined, book: "DraftKings" }), /invalid/i);
await assert.rejects(collect({ ...combined, outcomes: [{...combined.outcomes[0], point: 0.5}] }), /invalid/i);
await assert.rejects(collect({ ...combined, outcomes: [{...combined.outcomes[0], provider_updated_at: null}] }), /invalid/i);
assert.equal((await collect({ ...combined, outcomes: [] })).book_quotes_inserted, 1);
await assert.rejects(
  run("20261208110000_soccer_premier_league.sql"),
  /changed; review|already exists/,
);
console.log("soccer-premier-league: ok");

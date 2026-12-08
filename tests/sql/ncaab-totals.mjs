// College basketball totals: FanDuel and other books' Over/Under for NCAAB games are accepted with
// the same checks as every other market; college props stay out. Run: node tests/sql/ncaab-totals.mjs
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
await db.exec(
  readFileSync(
    "supabase/migrations/20261031145407_multisport_backend.sql",
    "utf8",
  ),
);
await db.exec(
  readFileSync(
    "supabase/migrations/20261031200000_sports_book_quotes.sql",
    "utf8",
  ),
);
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
  sport: "ncaab",
  provider_id: "401",
  slug: "sample-college",
  start_time: new Date(now + 3600000).toISOString(),
  start_time_tbd: false,
  completed: false,
  away: { id: "a", provider_id: "1", name: "Away U" },
  home: { id: "b", provider_id: "2", name: "Home St" },
  source: src,
};
const rpc = async (n, p) =>
  (await db.query(`select public.${n}($1) r`, [p])).rows[0].r;
await rpc("ingest_sports", { sport: "ncaab", source, games: [game] });
const id = (await db.query("select id from public.sports_games")).rows[0].id;
const over = {
  game_id: id,
  sport: "ncaab",
  book: "FanDuel",
  market: "totals",
  period: "full_game",
  selection: "Over",
  player: null,
  athlete_id: null,
  side: null,
  direction: "Over",
  line: 141.5,
  odds: -110,
  observed_at: at,
  expires_at: new Date(now + 25 * 60000).toISOString(),
  settlement: "including_overtime",
  settlement_note: "Full game including overtime",
  source: src,
};
const snap = {
  game_id: id,
  book: "DraftKings",
  market: "totals",
  observed_at: at,
  outcomes: [
    { name: "Over", point: 141.5, price: -108 },
    { name: "Under", point: 141.5, price: -112 },
  ],
};

// Before: the college allowlist refuses totals.
await assert.rejects(
  rpc("ingest_sports", { sport: "ncaab", source, markets: [over] }),
  /Invalid/,
);
await assert.rejects(
  rpc("ingest_sports_books", { sport: "ncaab", snapshots: [snap] }),
  /Invalid or stale/,
);

await db.exec(
  readFileSync("supabase/migrations/20261208090000_ncaab_totals.sql", "utf8"),
);
assert.equal(
  (
    await rpc("ingest_sports", {
      sport: "ncaab",
      source,
      markets: [over, { ...over, selection: "Under", direction: "Under" }],
    })
  ).markets_inserted,
  2,
);
assert.equal(
  (await rpc("ingest_sports_books", { sport: "ncaab", snapshots: [snap] }))
    .book_quotes_inserted,
  1,
);
// Everything else still holds: a total needs a direction and a line; college props stay out.
await assert.rejects(
  rpc("ingest_sports", {
    sport: "ncaab",
    source,
    markets: [{ ...over, direction: null }],
  }),
  /Invalid/,
);
await assert.rejects(
  rpc("ingest_sports", {
    sport: "ncaab",
    source,
    markets: [{ ...over, line: null }],
  }),
  /Invalid/,
);
await assert.rejects(
  rpc("ingest_sports", {
    sport: "ncaab",
    source,
    markets: [{ ...over, market: "player_points", player: "X" }],
  }),
  /Invalid/,
);
await assert.rejects(
  rpc("ingest_sports_books", {
    sport: "ncaab",
    snapshots: [{ ...snap, market: "player_points" }],
  }),
  /Invalid or stale/,
);
// Re-running the migration on already-widened functions fails loudly instead of guessing.
await assert.rejects(
  db.exec(
    readFileSync("supabase/migrations/20261208090000_ncaab_totals.sql", "utf8"),
  ),
  /changed; review/,
);
console.log("ncaab-totals: ok");

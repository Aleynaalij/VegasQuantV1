// Saved prop lays: every leg rebuilt from FanDuel's current quote, owner-only, before tipoff.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
await db.exec(`
create role anon; create role authenticated;
create schema private; create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table private.members(user_id uuid primary key);
create function private.has_membership() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from private.members where user_id=auth.uid())$$;
grant usage on schema private to authenticated, anon; grant usage on schema public to authenticated, anon;
create table public.nba_games(id uuid primary key default gen_random_uuid(), away_team text, home_team text, away_abbreviation text, home_abbreviation text, tipoff timestamptz, tipoff_tbd boolean default false);
create table public.nba_observations(id uuid primary key default gen_random_uuid(), game_id uuid, kind text, observed_at timestamptz, recorded_at timestamptz, payload jsonb);
revoke all on public.nba_observations from public, anon, authenticated;
`);
for (const m of ["20261204040000_member_prop_lays", "20261204050000_member_prop_lays_quote_time", "20261204060000_member_prop_lays_line_window"])
  await db.exec(readFileSync(`supabase/migrations/${m}.sql`, "utf8"));

const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
const C = "00000000-0000-0000-0000-00000000000c";
await db.exec(`insert into auth.users values('${A}'),('${B}'),('${C}'); insert into private.members values('${A}'),('${B}');`);
const game = async (hours, abbr) =>
  (await db.query(
    `insert into public.nba_games(away_team,home_team,away_abbreviation,home_abbreviation,tipoff) values($1,$2,$3,$4,now()+make_interval(mins=>$5)) returning id`,
    [`${abbr} Away`, `${abbr} Home`, `${abbr}A`, `${abbr}H`, Math.round(hours * 60)],
  )).rows[0].id;
const later = await game(3, "LA");
const started = await game(-0.5, "ST");
const quote = (g, market, minsAgo, outcomes) =>
  db.query(
    `insert into public.nba_observations(game_id,kind,observed_at,recorded_at,payload) values($1,'prop',now()-make_interval(mins=>$2),now()-make_interval(mins=>$2),$3)`,
    [g, minsAgo, { book: "FanDuel", market, outcomes }],
  );
// An older quote with a different line, then the current one.
await quote(later, "player_points", 90, [{ name: "Over", description: "Jrue Holiday", point: 12.5, price: -150 }]);
await quote(later, "player_points", 10, [
  { name: "Over", description: "Jrue Holiday", point: 13.5, price: -128 },
  { name: "Under", description: "Jrue Holiday", point: 13.5, price: 100 },
  { name: "Over", description: "Kevin Love", point: 8.5, price: 110 },
]);
await quote(later, "player_rebounds", 10, [{ name: "Over", description: "Jrue Holiday", point: 4.5, price: -105 }]);
await quote(started, "player_points", 10, [{ name: "Over", description: "Late Guy", point: 10.5, price: -110 }]);
// A different book never counts.
await db.query(`insert into public.nba_observations(game_id,kind,recorded_at,payload) values($1,'prop',now(),$2)`, [
  later, { book: "DraftKings", market: "player_points", outcomes: [{ name: "Over", description: "Jrue Holiday", point: 20.5, price: 300 }] },
]);

const as = (uid) =>
  db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid}',false); set role ${uid ? "authenticated" : "anon"};`);
const leg = (o = {}) => ({ game_id: later, market: "player_points", player: "Jrue Holiday", athlete_id: "6442", line: 13.5, side: "over", price: 999, ...o });
const save = (title, legs) => db.query(`select public.create_member_prop_lay($1,$2) id`, [title, JSON.stringify(legs)]);
const rejects = async (legs, pattern, title = "My lay") =>
  assert.rejects(save(title, legs), (e) => pattern.test(e.message), String(pattern));

await as(A);
const two = [leg(), leg({ player: "Kevin Love", athlete_id: "3449", line: 8.5 })];
const id = (await save("  Tonight  ", two)).rows[0].id;
const row = (await db.query(`select title, legs, first_tipoff from public.member_prop_lays where id=$1`, [id])).rows[0];
assert.equal(row.title, "Tonight");
assert.equal(row.legs.length, 2);
assert.equal(row.legs[0].price, -128, "price comes from FanDuel's current quote, not the client");
assert.equal(row.legs[0].game, "LAA @ LAH");
assert.equal(row.legs[1].athlete_id, "3449");
assert.ok(Math.abs(Date.parse(row.legs[0].quoted_at) - (Date.now() - 10 * 60e3)) < 60e3, "quoted_at is FanDuel's time");

// Saving the same legs again keeps one row and takes the new name.
assert.equal((await save("Renamed", [...two].reverse())).rows[0].id, id);
assert.equal((await db.query(`select count(*)::int n, max(title) t from public.member_prop_lays`)).rows[0].n, 1);

// Under side and a second stat for the same player are fine.
await save("Mix", [leg({ side: "under" }), leg({ market: "player_rebounds", line: 4.5 })]);

await rejects([leg()], /two to twelve/);
await rejects([leg(), leg({ side: "under" })], /one line per player and stat/);
await rejects([leg({ line: 12.5 }), leg({ player: "Kevin Love", line: 8.5 })], /has moved/, "old line");
await rejects([leg({ line: 20.5 }), leg({ player: "Kevin Love", line: 8.5 })], /has moved/, "other book's line");
await rejects([leg({ game_id: started, player: "Late Guy", line: 10.5 }), leg()], /not started/);
await rejects([leg({ market: "player_assists" }), leg()], /not valid/);
await rejects([leg({ line: "13.5" }), leg()], /not valid/);
await rejects(two, /under 80/, " ");
await rejects(two, /under 80/, "x".repeat(81));
const badAthlete = (await save("Odd id", [leg({ athlete_id: "<img>" }), leg({ player: "Kevin Love", line: 8.5 })])).rows[0].id;
assert.equal((await db.query(`select legs->0->>'athlete_id' a from public.member_prop_lays where id=$1`, [badAthlete])).rows[0].a, null);

// A stale quote (no FanDuel snapshot in the last 3 hours) is refused.
await db.exec(`reset role; update public.nba_observations set observed_at=now()-interval '4 hours' where payload->>'market'='player_rebounds';`);
await as(A);
await rejects([leg({ market: "player_rebounds", line: 4.5 }), leg()], /no longer current/);

// A quote ingested just now but stamped 5 hours old by FanDuel is not current either.
await db.exec(`reset role;`);
await db.query(`insert into public.nba_observations(game_id,kind,observed_at,recorded_at,payload) values($1,'prop',now()-interval '5 hours',now(),$2)`, [
  later, { book: "FanDuel", market: "player_rebounds", outcomes: [{ name: "Over", description: "Jrue Holiday", point: 4.5, price: -105 }] },
]);
await as(A);
await rejects([leg({ market: "player_rebounds", line: 4.5 }), leg()], /no longer current/);

// The window follows the fetch schedule: 7h when tip is over 8h away, 1h inside the last 2h.
await db.exec(`reset role;`);
const tonight = await game(12, "TN");
const soon = await game(1, "SN");
await quote(tonight, "player_points", 5 * 60, [{ name: "Over", description: "Far Guy", point: 20.5, price: -110 }, { name: "Over", description: "Other Guy", point: 9.5, price: 105 }]);
await quote(tonight, "player_rebounds", 8 * 60, [{ name: "Over", description: "Far Guy", point: 6.5, price: -110 }]);
await quote(soon, "player_points", 90, [{ name: "Over", description: "Near Guy", point: 11.5, price: -110 }]);
await as(A);
const far = (o) => leg({ game_id: tonight, player: "Far Guy", line: 20.5, ...o });
await save("Morning", [far(), far({ player: "Other Guy", line: 9.5 })]);
await rejects([far({ market: "player_rebounds", line: 6.5 }), far()], /no longer current/);
await rejects([leg({ game_id: soon, player: "Near Guy", line: 11.5 }), leg()], /no longer current/);

// Owners only: B sees and deletes nothing of A's; non-members and visitors cannot save.
await as(B);
assert.equal((await db.query(`select count(*)::int n from public.member_prop_lays`)).rows[0].n, 0);
await db.query(`delete from public.member_prop_lays where id=$1`, [id]);
await as(A);
assert.equal((await db.query(`select count(*)::int n from public.member_prop_lays where id=$1`, [id])).rows[0].n, 1);
await assert.rejects(db.query(`insert into public.member_prop_lays(user_id,title,leg_keys,legs,first_tipoff) values($1,'x','{a,b}','[1,2]',now())`, [A]));
await as(C);
await rejects(two, /active membership/);
await as("");
await assert.rejects(save("x", two));
await as(A);
await db.query(`delete from public.member_prop_lays where id=$1`, [id]);
assert.equal((await db.query(`select count(*)::int n from public.member_prop_lays where id=$1`, [id])).rows[0].n, 0);
console.log("member prop lays: ok");

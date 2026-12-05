// Saved prop lays: every leg rebuilt from FanDuel's current quote, owner-only, before tipoff.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
await db.exec(`
create role anon; create role authenticated;
create schema private; create schema auth;
create table auth.users(id uuid primary key, deleted_at timestamptz, banned_until timestamptz, is_anonymous boolean default false);
create table auth.sessions(id uuid primary key, user_id uuid not null, not_after timestamptz);
create function auth.jwt() returns jsonb language sql stable as
  $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table private.members(user_id uuid primary key);
create function private.has_membership() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from private.members where user_id=auth.uid())$$;
create function private.age_member_allowed() returns boolean language sql stable as $$select current_setting('request.fixture_age',true) is distinct from 'denied'$$;
grant usage on schema private to authenticated, anon; grant usage on schema public to authenticated, anon;
create table public.nba_games(id uuid primary key default gen_random_uuid(), away_team text, home_team text, away_abbreviation text, home_abbreviation text, tipoff timestamptz, tipoff_tbd boolean default false);
create table public.nba_observations(id uuid primary key default gen_random_uuid(), game_id uuid, kind text, observed_at timestamptz, recorded_at timestamptz, payload jsonb);
revoke all on public.nba_observations from public, anon, authenticated;
create table public.games(id uuid primary key default gen_random_uuid(), sport text, away_team text, home_team text, kickoff timestamptz, kickoff_tbd bool);
create table public.source_observations(id uuid primary key default gen_random_uuid(), game_id uuid, kind text, provider text, source text, observed_at timestamptz, recorded_at timestamptz, payload jsonb);
create table public.sports_games(id uuid primary key default gen_random_uuid(), sport text, start_time timestamptz, payload jsonb);
create table public.sports_markets(id uuid primary key default gen_random_uuid(), game_id uuid, observed_at timestamptz, expires_at timestamptz, payload jsonb);
revoke all on public.source_observations,public.sports_markets from public,anon,authenticated;
`);
for (const m of ["20261204040000_member_prop_lays", "20261204050000_member_prop_lays_quote_time", "20261204060000_member_prop_lays_line_window", "20261204141000_multisport_member_prop_lays"])
  await db.exec(readFileSync(`supabase/migrations/${m}.sql`, "utf8"));

const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
const C = "00000000-0000-0000-0000-00000000000c";
await db.exec(`insert into auth.users(id) values('${A}'),('${B}'),('${C}'); insert into private.members values('${A}'),('${B}');`);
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

const sa = "10000000-0000-0000-0000-00000000000a";
const sb = "10000000-0000-0000-0000-00000000000b";
const sc = "10000000-0000-0000-0000-00000000000c";
const sessionsByUser = { [A]: sa, [B]: sb, [C]: sc };
await db.exec(`insert into auth.sessions values
('${sa}','${A}',now()+interval '20 minutes'),
('${sb}','${B}',now()+interval '20 minutes'),
('${sc}','${C}',now()+interval '20 minutes')`);
const as = (uid) =>
  db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid}',false); select set_config('request.jwt.claims','${JSON.stringify({session_id:sessionsByUser[uid]})}',false); set role ${uid ? "authenticated" : "anon"};`);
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
// A mixed slip saves source prices for all three sports. A spoofed client price is ignored.
await db.exec("reset role");
const football = (await db.query("insert into public.games(sport,away_team,home_team,kickoff,kickoff_tbd) values('nfl','Visitor','Host',now()+interval '3 hours',false) returning id")).rows[0].id;
const hockey = (await db.query("insert into public.sports_games(sport,start_time,payload) values('nhl',now()+interval '1 hour',$1) returning id",[{
  away:{name:"New Jersey Devils"},home:{name:"Ottawa Senators"},completed:false,start_time_tbd:false,status:"STATUS_SCHEDULED",
}])).rows[0].id;
const footballSnapshot = (mins, outcomes, book = "FanDuel", quote_phase) => db.query("insert into public.source_observations(game_id,kind,provider,source,observed_at,recorded_at,payload) values ($1,'odds','The Odds API props','https://example.test/source',now()-make_interval(mins=>$2),now()-make_interval(mins=>$2),$3)", [football, mins, { book, market:"player_pass_yds", outcomes, quote_phase }]);
const hockeyQuote = (mins, expiry, direction, line, odds) => db.query("insert into public.sports_markets(game_id,observed_at,expires_at,payload) values ($1,date_trunc('minute',now())-make_interval(mins=>$2),now()+make_interval(mins=>$3),$4)", [hockey, mins, expiry, {
  sport:"nhl",book:"FanDuel",market:"player_goals",period:"full_game",settlement:"skater_stats_excluding_shootout",
  player:"Skater One", athlete_id:"42", direction,line,odds, source:{url:"https://example.test/hockey"},
}]);
const yards = (point, price) => ({description:"Passer One",name:"Over",point,price});
await footballSnapshot(20,[yards(202.5,-140)]);
await footballSnapshot(10,[yards(210.5,-110)]);
await footballSnapshot(5,[yards(222.5,300)],"DraftKings");
await footballSnapshot(4,[yards(212.5,100)],"FanDuel","in_play");
await hockeyQuote(12, 15, "Over", 0.5, 125);
await hockeyQuote(12, 15, "Under", 0.5, -140);
const nfl = leg({sport:"nfl",game_id:football,market:"player_pass_yds",player:"Passer One",line:210.5});
const nhl = leg({sport:"nhl",game_id:hockey,market:"player_goals",player:"Skater One",line:0.5});
await as(A);
const mix = (await save("Mixed",[leg(),nfl,nhl])).rows[0].id;
const stored = (await db.query("select legs from public.member_prop_lays where id=$1",[mix])).rows[0].legs;
assert.deepEqual(stored.map((l) => [l.sport,l.price]), [["nba",-128],["nfl",-110],["nhl",125]]);
assert.equal(stored[1].athlete_id,null);
assert.equal(stored[2].athlete_id,"42");
await rejects([leg(),{...nfl,line:202.5}],/has moved/);
await rejects([leg(),{...nfl,line:222.5}],/has moved/);
await rejects([leg(),{...nfl,sport:"nhl"}],/not valid/);
await rejects([leg(),{...nhl,market:"player_shots_on_goal"}],/not valid/);
await rejects([nfl,nfl],/one line per player and stat/);
await as(B);
assert.equal((await db.query("select count(*)::int n from public.member_prop_lays where id=$1",[mix])).rows[0].n,0);
await as(C);
await rejects([nfl,nhl],/active membership/);
await db.exec("reset role");
await footballSnapshot(2,[]); // Provider withdraws every outcome: old price must not reappear.
await hockeyQuote(1,-1,"Over",0.5,130); // A newer but expired market can't revive older prices.
await as(A);
await db.exec("select set_config('request.fixture_age','denied',false)");
await rejects([nfl,nhl],/Age verification required/);
await db.exec("select set_config('request.fixture_age','allowed',false)");
await rejects([leg(),nfl],/has moved/);
await rejects([leg(),nhl],/has moved/);
console.log("NBA and cross-sport member prop lays: ok");

// Run the checked-in age/session functions too, with synthetic identities and
// JWT claims. This validates the DB gate, not hosted Supabase Auth sign-in.
await db.exec(`
reset role;
alter function private.has_membership() rename to before_age_has_membership;
`);
const ageMigration = readFileSync("supabase/migrations/20261014103812_verified_age_gate.sql", "utf8");
const ageBlock = ageMigration.slice(ageMigration.indexOf("create table private.age_policy"), ageMigration.indexOf("create function private.age_verification_status"));
assert.match(ageBlock, /auth\.sessions/);
await db.exec(ageBlock.replace('create function private.age_member_allowed()', 'create or replace function private.age_member_allowed()'));
await db.exec(`
create function private.has_membership() returns boolean language plpgsql security definer set search_path='' as
  $$begin return private.age_member_allowed() and private.before_age_has_membership();end$$;
update private.age_policy set enforced=true;
insert into private.age_checks(user_id,state,policy_version,consent_version)
  values ('${A}','verified',1,'fixture'), ('${B}','underage',1,'fixture'), ('${C}','verified',1,'fixture');
`);
await footballSnapshot(0,[yards(210.5,-112)]);
const session = async (user, id) => {
  await as(user);
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({session_id:id})]);
};
await session(A,sa);
const gated = (await save("Verified session",[leg(),nfl])).rows[0].id;
assert.equal((await db.query("select count(*)::int n from public.member_prop_lays where id=$1",[gated])).rows[0].n,1);
const countVisible = async () =>
  (await db.query("select count(*)::int n from public.member_prop_lays where id=$1",[gated])).rows[0].n;
const assertNoHistory = async () => {
  assert.equal(await countVisible(),0);
  assert.equal((await db.query("delete from public.member_prop_lays where id=$1 returning id",[gated])).rows.length,0);
};
// Own history remains visible after ordinary membership ends, not after session or age denial.
await db.exec(`reset role; delete from private.members where user_id='${A}'`);
await session(A,sa);
assert.equal(await countVisible(),1);
await rejects([leg(),nfl],/active membership/);
await db.exec(`reset role; insert into private.members values ('${A}')`);
await session(A,sb);
await assertNoHistory();
await rejects([leg(),nfl],/active membership/);
await session(B,sb);
await rejects([leg(),nfl],/active membership/);
await session(C,sc);
await rejects([leg(),nfl],/active membership/);

// Even with age enforcement switched off, the saved-lay gate verifies the live session.
await db.exec("reset role; update private.age_policy set enforced=false");
await session(A,undefined);
await assertNoHistory();
await rejects([leg(),nfl],/session has ended/);
await session(A,"not-a-session");
await assertNoHistory();
await rejects([leg(),nfl],/session has ended/);
await db.exec(`reset role; update auth.sessions set not_after=now()-interval '1 second' where id='${sa}'`);
await session(A,sa);
await assertNoHistory();
await rejects([leg(),nfl],/session has ended/);
await db.exec(`reset role; delete from auth.sessions where id='${sa}'`);
await session(A,sa);
await assertNoHistory();
await rejects([leg(),nfl],/session has ended/);
await db.exec("reset role; update private.age_policy set enforced=true");
console.log("Member Save session gate: verified, mismatched, underage, non-member, expired and revoked cases passed (synthetic claims).");

// Rehearse restoring NBA-only writes without deleting saved records or losing the session gate.
await db.exec("reset role");
await db.query("insert into auth.sessions values($1,$2,now()+interval '20 minutes')",[sa,A]);
await db.exec(readFileSync("supabase/rollback/20261204141000_multisport_member_prop_lays_writer.sql","utf8"));
await session(A,sa);
const nbaAfterRollback = (await save("NBA after rollback",two)).rows[0].id;
assert.ok(nbaAfterRollback);
const priorMixed = (await db.query("select legs from public.member_prop_lays where id=$1",[gated])).rows[0]?.legs;
assert.deepEqual(priorMixed?.map((l)=>l.sport),["nba","nfl"]);
await rejects([leg(),nfl],/not valid/);
// An expired session and an age-denied member may not write after rollback either.
await db.exec(`reset role; update private.age_policy set enforced=false; update auth.sessions set not_after=now()-interval '1 second' where id='${sa}'`);
await session(A,sa);
await rejects(two,/session has ended/);
await db.exec(`reset role; update private.age_policy set enforced=true; update auth.sessions set not_after=now()+interval '20 minutes' where id='${sa}'; update private.age_checks set state='underage' where user_id='${A}'`);
await session(A,sa);
await rejects(two,/active membership|Age verification required/);
await db.exec(`reset role; update private.age_checks set state='verified' where user_id='${A}'`);
const candidateSql=readFileSync("supabase/migrations/20261204141000_multisport_member_prop_lays.sql","utf8");
await db.exec(candidateSql.slice(candidateSql.indexOf("create or replace function private.create_member_prop_lay(")));
await session(A,sa);
assert.equal((await save("Mixed restored",[leg(),nfl])).rows[0].id,gated);
await db.close();
console.log("Save rollback and reapply: legacy NBA passed, preserved mixed rows, restored exact same mixed save ID.");

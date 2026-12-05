// Soccer saves: the database itself requires the caller's live persisted session,
// and saved lays stay owner-only for read and delete. Synthetic identities only.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
try {
  await db.exec(`
create role anon; create role authenticated; create role service_role bypassrls;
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
  for (const m of [
    "20261204040000_member_prop_lays",
    "20261204050000_member_prop_lays_quote_time",
    "20261204060000_member_prop_lays_line_window",
    "20261204141000_multisport_member_prop_lays",
    "20261204170000_soccer_source_tables",
    "20261204171000_soccer_quote_ingest_and_lays",
    "20261204172000_soccer_lay_board",
    "20261205120000_soccer_quote_books",
    "20261205140000_soccer_lay_book_identity",
    "20261205170000_soccer_lay_live_session",
  ])
    await db.exec(readFileSync(`supabase/migrations/${m}.sql`, "utf8"));

  const A = "00000000-0000-0000-0000-00000000000a";
  const B = "00000000-0000-0000-0000-00000000000b";
  const sa = "10000000-0000-4000-8000-00000000000a";
  const sb = "10000000-0000-4000-8000-00000000000b";
  await db.exec(`
insert into auth.users(id) values('${A}'),('${B}');
insert into private.members values('${A}'),('${B}');
insert into auth.sessions values('${sa}','${A}',now()+interval '20 minutes'),('${sb}','${B}',now()+interval '20 minutes');`);

  // Two current pilot quotes (FanDuel goals, DraftKings corners) on a scheduled match.
  const teams = (await db.query(`insert into soccer_teams(provider,provider_team_id,name)
    values ('the-odds-api','h','Home'),('the-odds-api','a','Away') returning id`)).rows;
  const match = (await db.query(`insert into soccer_matches(competition_key,season,provider,provider_match_id,
     home_team_id,away_team_id,kickoff,status,source_url,retrieved_at)
     values ('soccer_epl','2026','the-odds-api','pilot',$1,$2,now()+interval '1 hour','scheduled','https://example.com',now())
     returning id`, teams.map((t) => t.id))).rows[0].id;
  const source = "https://api.the-odds-api.com/v4/sports/soccer_epl/events/pilot/odds";
  await db.exec("set role service_role");
  await db.query(`select ingest_soccer_quotes($1,'match_goals',now()-interval '5 minutes',$2,$3,'FanDuel')`,
    [match, source, JSON.stringify([{ line: 1.5, over_price: -325, under_price: 250 }])]);
  await db.query(`select ingest_soccer_quotes($1,'match_corners',now()-interval '5 minutes',$2,$3,'DraftKings')`,
    [match, source, JSON.stringify([{ line: 9.5, over_price: -110, under_price: -125 }])]);
  await db.exec("reset role");
  const legs = JSON.stringify(
    (await db.query("select id as quote_id from soccer_quotes order by market")).rows
      .map((r, i) => ({ quote_id: r.quote_id, side: i ? "under" : "over" })),
  );

  const session = async (user, id) => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user ?? ""]);
    await db.query("select set_config('request.jwt.claims',$1,false)",
      [id === undefined ? "{}" : JSON.stringify({ session_id: id })]);
    await db.exec(`set role ${user ? "authenticated" : "anon"}`);
  };
  const save = () => db.query("select create_member_soccer_lay('Pilot',$1) id", [legs]);
  const board = async () => (await db.query("select * from current_soccer_lay_quotes()")).rows.length;
  const ended = /session has ended/;

  // Verified live session: the board shows both lines and Save works.
  await session(A, sa);
  assert.equal(await board(), 2);
  const id = (await save()).rows[0].id;
  assert.equal(typeof id, "string");
  assert.equal((await db.query("select id from member_prop_lays")).rows.length, 1);

  // Owner-only: B neither sees nor deletes A's lay; B can save its own.
  await session(B, sb);
  assert.equal((await db.query("select id from member_prop_lays")).rows.length, 0);
  assert.equal((await db.query("delete from member_prop_lays where id=$1 returning id", [id])).rows.length, 0);
  const bId = (await save()).rows[0].id;
  assert.notEqual(bId, id);
  await db.exec("reset role");
  assert.equal((await db.query("select id from member_prop_lays")).rows.length, 2, "B's delete removed nothing");

  // Missing, mismatched, expired and revoked sessions: no board, no Save, no delete.
  const denied = async (user, sid, label) => {
    await session(user, sid);
    assert.equal(await board(), 0, `${label}: board hidden`);
    await assert.rejects(save(), ended, `${label}: save refused`);
    assert.equal((await db.query("delete from member_prop_lays where id=$1 returning id", [id])).rows.length, 0,
      `${label}: delete refused`);
  };
  await denied(A, undefined, "no session claim");
  await denied(A, "not-a-session", "unknown session");
  await denied(A, sb, "another user's session");
  await db.exec(`reset role; update auth.sessions set not_after=now()-interval '1 second' where id='${sa}'`);
  await denied(A, sa, "expired session");
  await db.exec(`reset role; update auth.sessions set not_after=now()+interval '20 minutes' where id='${sa}'`);
  await db.exec(`reset role; update auth.users set banned_until=now()+interval '1 day' where id='${A}'`);
  await denied(A, sa, "banned user");
  await db.exec(`reset role; update auth.users set banned_until=null where id='${A}'`);
  await db.exec(`reset role; delete from auth.sessions where id='${sa}'`);
  await denied(A, sa, "revoked session");
  await session(null, undefined);
  await assert.rejects(save(), /permission denied/);

  // Signing in again restores access; the owner then deletes exactly their own lay.
  await db.exec(`reset role; insert into auth.sessions values('${sa}','${A}',now()+interval '20 minutes')`);
  await session(A, sa);
  assert.equal(await board(), 2);
  assert.equal((await save()).rows[0].id, id, "re-saving refreshes the same lay");
  assert.deepEqual((await db.query("delete from member_prop_lays where id=$1 returning id", [id])).rows, [{ id }]);
  await db.exec("reset role");
  assert.deepEqual((await db.query("select id from member_prop_lays")).rows, [{ id: bId }]);
  console.log("Soccer Save session gate and owner-only read/delete: live, missing, mismatched, expired, banned and revoked cases passed (synthetic claims).");
} finally {
  await db.close();
}

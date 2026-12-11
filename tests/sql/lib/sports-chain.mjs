// The production shape of the NHL sports writers: every migration that defines or patches
// ingest_sports, sports_reserve_credits, create_member_prop_lay, sports_home, sports_grade_market and
// the #386 scorer snapshot writer, replayed in order on PGlite. The SOG SQL test proves this replay
// rebuilds the exact production body hashes; the SOG browser smoke runs on the same database.
// Membership, age and the signed-in user come from settings: app.member, app.age, app.uid.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

export const SPORTS_CHAIN = [
  "20261031145407_multisport_backend",
  "20261031152818_multisport_publishing_access",
  "20261031180100_sports_result_retractions",
  "20261031200000_sports_book_quotes",
  "20261031175232_sports_home_lightweight",
  "20261107230653_sports_slate_light",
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
];

/** Runs one migration or rollback file as its own session would: its pg_temp helper is dropped after. */
export async function runSql(db, file) {
  await db.exec(readFileSync(file, "utf8"));
  await db.exec(
    "drop function if exists pg_temp.patch(text,text[]); drop function if exists pg_temp.patch(text,text,text[])",
  );
}

export async function sportsChainDb() {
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
  for (const m of SPORTS_CHAIN)
    await runSql(db, `supabase/migrations/${m}.sql`);
  return db;
}

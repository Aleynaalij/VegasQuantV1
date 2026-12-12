// Extract the candidate's readers and checks, never the scheduled jobs.
import { readFileSync, readdirSync } from "node:fs";
const dir = "supabase/migrations/";
function read(prefix) {
  const files = readdirSync(dir).filter((f) => f.startsWith(prefix));
  if (files.length !== 1) throw Error(prefix);
  return readFileSync(dir + files[0], "utf8");
}
function fn(prefix, name) {
  const sql = read(prefix),
    pos = sql.indexOf("function " + name + "(");
  if (pos < 0) throw Error(name);
  return sql.slice(
    sql.lastIndexOf("create ", pos),
    sql.indexOf("$$;", pos) + 3,
  );
}
const age = read("20261014103812");
const member = read("20260930133259");
const dealer = readFileSync("tests/sql/dealer-only-feed.mjs", "utf8");
function section(start, end) {
  const a = dealer.indexOf(start),
    b = dealer.indexOf(end, a);
  if (a < 0 || b < a) throw Error(start);
  return dealer.slice(a, b);
}
console.log(`
-- PostgREST verifies GoTrue signatures and supplies request.jwt.claims.
-- No injected identity, synthetic session rows, or membership override.
-- Supabase Auth already installed these readers. Require its own implementations.
grant execute on function auth.jwt(),auth.uid() to anon,authenticated,service_role;
create schema private;
grant usage on schema private,auth to anon,authenticated,service_role;
create table private.admin_users(user_id uuid primary key);
create table private.billing_subscriptions(user_id uuid,blocked boolean,paid_until timestamptz);
${member.slice(0, member.indexOf("create table private.billing_orders"))}
${fn("20260930111253", "private.immutable")}
${fn("20260930133259", "private.is_admin")}
${fn("20260930111253", "public.is_admin")}
${fn("20261001124054", "private.has_membership")}
${fn("20261001130201", "private.membership_status")}
${fn("20260930133259", "public.membership_status")}
${age.slice(0, age.indexOf("create function private.begin_age_check"))}
update private.age_policy set enforced=true;
create table public.feed_runs(provider text,status text,details jsonb,created_at timestamptz default now());
${section("create table private.zone_automation", "create table private.age_policy")}
alter table public.community_profiles add column avatar text;
alter table public.community_profiles enable row level security;
create policy fixture_self on public.community_profiles for select to authenticated
 using(user_id=auth.uid() and private.age_member_allowed());
grant select on public.community_profiles to authenticated;
${fn("20261106221738", "private.is_dealer_publisher")}
${fn("20261014041536", "private.community_member_allowed")}
${section(" revoke all on function private.is_dealer_publisher", "end loop; end $$;")}end loop; end $$;
revoke all on all tables in schema private from public,anon,authenticated;
revoke execute on function private.community_member_allowed(uuid) from anon,public;
${read("20261109212303")}
${["20261031145407", "20261031200000", "20261031175232", "20261208090000", "20261208110000"].map(read).join("\n")}
drop function pg_temp.patch(text,text[]);
${read("20261208140000")}
${read("20261208070000")}
${read("20261210211000")}
update private.sports_feed_settings set lines_enabled=false,props_enabled=false;
`);

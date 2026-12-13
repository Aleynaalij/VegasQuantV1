// Home headlines: drafts from synthetic finals and schedules, admin-only queue and review, Home reads
// approved headlines only. Synthetic data; runs the real migration on PGlite.
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
const admin = "00000000-0000-4000-8000-0000000000a1",
  member = "00000000-0000-4000-8000-0000000000b2";
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema private; create schema auth;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('app.uid', true), '')::uuid$$;
create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('aal', coalesce(nullif(current_setting('app.aal', true), ''), 'aal1'))$$;
create table private.admin_users(user_id uuid primary key);
insert into private.admin_users values ('${admin}');
create function private.is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(auth.jwt()->>'aal','aal1')='aal2' and exists(select 1 from private.admin_users where user_id=(select auth.uid()));
$$;
create function private.age_member_allowed() returns boolean language sql as $$select auth.uid() is not null$$;
create table public.nba_games(id uuid primary key, provider_id text, slug text, away_team text, home_team text,
  away_abbreviation text, home_abbreviation text, tipoff timestamptz, tipoff_tbd boolean default false, venue text,
  season int, season_type int, status text, away_score int, home_score int);
create table public.nba_player_results(game_id uuid, athlete_id text, player text, name_key text, team text, side text,
  played boolean, minutes int, points int, rebounds int, assists int);
create table public.sports_games(id uuid primary key, sport text, provider_id text, slug text, start_time timestamptz, payload jsonb);
create table public.nhl_skater_games(game_id uuid, athlete_id text, player text, team_id text, position text, shots int, goals int);
create table public.sports_markets(id uuid primary key default gen_random_uuid(), game_id uuid, observed_at timestamptz, payload jsonb);
grant usage on schema public, private, auth to anon, authenticated;
grant execute on all functions in schema auth to anon, authenticated;
`);
await db.exec(fs.readFileSync("supabase/migrations/20261212120000_home_headlines.sql", "utf8"));
await db.exec(fs.readFileSync("supabase/migrations/20261213030000_home_headline_room_links.sql", "utf8"));

const existingPromo = "00000000-0000-4000-8000-0000000000f1";
const held = (await db.query(
  `insert into private.home_headlines
    (id,kind,sport,status,headline,link,source_url,publish_until,reviewed_at,reviewed_by)
    values ($1,'custom','nfl','approved','Existing NFL promo','/nfl','https://example.com/nfl',now()+interval '2 hours',now(),$2)
    returning publish_until`, [existingPromo, admin],
)).rows[0].publish_until;
await db.exec(fs.readFileSync("supabase/migrations/20261213140500_home_headline_publication_window.sql", "utf8"));
assert.deepEqual((await db.query("select publish_until from private.home_headlines where id=$1",[existingPromo])).rows[0].publish_until, held);
await db.query("delete from private.home_headlines where id=$1",[existingPromo]);

const now = "2026-12-12T12:00:00Z";
const g = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
// NBA: season of 12 finals per team so averages and records exist.
let gid = 100;
const old = [];
for (let i = 0; i < 12; i++)
  for (const [home, away, homeWins] of [["AAA", "BBB", true], ["CCC", "DDD", true], ["BBB", "AAA", false], ["DDD", "CCC", false]])
    old.push(`('${g(gid++)}','x','x','${away} Team','${home} Team','${away}','${home}','2026-11-${String(1 + i).padStart(2, "0")}T00:00:00Z',false,null,2027,2,'STATUS_FINAL',${homeWins ? 90 : 110},${homeWins ? 110 : 90})`);
await db.exec(`insert into public.nba_games values ${old.join(",")};`);
// Season averages: Fixture Scorer averages 20 points.
await db.exec(`insert into public.nba_player_results select id, '1001', 'Fixture Scorer', 'fixture scorer', 'AAA', case when home_abbreviation='AAA' then 'home' else 'away' end, true, 30, 20, 5, 5
  from public.nba_games where 'AAA' in (home_abbreviation, away_abbreviation);`);
// Last night: AAA beat CCC; Fixture Scorer 34 (14 over average), a bench player 12-10-10.
await db.exec(`insert into public.nba_games values
  ('${g(1)}','x','x','CCC Team','AAA Team','CCC','AAA','2026-12-12T00:30:00Z',false,'Fixture Arena',2027,2,'STATUS_FINAL',101,108),
  ('${g(2)}','x','x','CCC Team','AAA Team','CCC','AAA','2026-12-13T00:30:00Z',false,'Fixture Arena',2027,2,'STATUS_SCHEDULED',null,null),
  ('${g(3)}','x','x','DDD Team','BBB Team','DDD','BBB','2026-12-13T01:30:00Z',false,null,2027,2,'STATUS_SCHEDULED',null,null);
insert into public.nba_player_results values
  ('${g(1)}','1001','Fixture Scorer','fixture scorer','AAA','home',true,36,34,6,4),
  ('${g(1)}','1002','Fixture Bench','fixture bench','CCC','away',true,30,12,10,10),
  ('${g(1)}','1003','Fixture Quiet','fixture quiet','CCC','away',true,30,28,3,3);`);
// NHL hat trick for the home side; NCAAB upset (+240) and a favourite win (-300).
const team = (id, abbr, name) => ({ provider_id: id, abbreviation: abbr, name: name + " Full", short_name: name });
const sg = (id, sport, start, home, away, hs, as_) =>
  `('${id}','${sport}','x','x','${start}','${JSON.stringify({ home, away, home_score: String(hs), away_score: String(as_), completed: true })}')`;
await db.exec(`insert into public.sports_games values
  ${sg(g(10), "nhl", "2026-12-12T00:00:00Z", team("26", "HHH", "Home Club"), team("1", "VVV", "Visitors"), 6, 2)},
  ${sg(g(11), "ncaab", "2026-12-11T23:00:00Z", team("57", "FAV", "Favourite"), team("58", "DOG", "Underdog"), 60, 66)},
  ${sg(g(12), "ncaab", "2026-12-11T23:00:00Z", team("59", "BIG", "Big"), team("60", "SML", "Small"), 80, 60)};
insert into public.nhl_skater_games values ('${g(10)}','2002','Fixture Sniper','26','C',7,3);
insert into public.sports_markets(game_id, observed_at, payload) values
  ('${g(11)}','2026-12-11T20:00:00Z','{"market":"h2h","book":"FanDuel","side":"away","odds":300}'),
  ('${g(11)}','2026-12-11T22:30:00Z','{"market":"h2h","book":"FanDuel","side":"away","odds":240}'),
  ('${g(11)}','2026-12-12T00:00:00Z','{"market":"h2h","book":"FanDuel","side":"away","odds":900}'),
  ('${g(12)}','2026-12-11T22:30:00Z','{"market":"h2h","book":"FanDuel","side":"home","odds":-300}');`);

const as = async (uid, aal, sql, params = []) => {
  await db.exec(`reset role; select set_config('app.uid', '${uid || ""}', false), set_config('app.aal', '${aal || ""}', false); set role ${uid ? "authenticated" : "anon"};`);
  try {
    return (await db.query(sql, params)).rows;
  } finally {
    await db.exec("reset role");
  }
};

// Drafting runs as the cron job (owner), never as a viewer.
const drafted = (await db.query(`select private.draft_home_headlines($1) n`, [now])).rows[0].n;
const rows = (await db.query(`select kind, sport, headline, dek, status, athlete_id, team_abbr, opp_abbr, link from private.home_headlines order by rank desc`)).rows;
const heads = rows.map((r) => r.headline);
assert.ok(heads.includes("Fixture Scorer scores 34 in win over CCC"), heads.join(" | "));
assert.ok(heads.includes("Fixture Bench triple-double: 12-10-10 vs AAA"));
assert.ok(!heads.some((h) => h.includes("Fixture Quiet")), "28 points with no season average is not a headline");
assert.ok(heads.includes("Hat trick: Fixture Sniper scores 3 in win over VVV"));
assert.ok(heads.includes("Upset: Underdog beat Favourite 66-60"));
assert.ok(!heads.some((h) => h.includes("Big beat")), "a favourite winning is not an upset");
assert.equal(rows.find((r) => r.headline.startsWith("Upset")).dek, "Underdog Full closed at +240 at FanDuel.", "the last price before the start, not after");
// AAA (25-0) v CCC (24-1) is the matchup; BBB and DDD are winless.
assert.ok(heads.includes("Big matchup: CCC Team at AAA Team"));
assert.ok(!heads.some((h) => h.includes("DDD Team at BBB Team")));
assert.equal(rows.find((r) => r.kind === "matchup").dek, "Sat 7:30 PM ET · Fixture Arena");
assert.equal(rows.find((r) => r.headline.startsWith("Fixture Scorer")).dek, "Final: AAA 108, CCC 101 · 6 reb, 4 ast · averaging 20.0");
assert.ok(rows.every((r) => r.status === "draft"), "nothing publishes itself");
assert.equal(drafted, rows.length);
// Re-running adds nothing.
assert.equal((await db.query(`select private.draft_home_headlines($1) n`, [now])).rows[0].n, 0);

// Home sees nothing until an admin approves.
assert.deepEqual((await as(null, null, "select public.home_headlines() h"))[0].h, []);
assert.deepEqual((await as(member, "aal2", "select public.home_headlines() h"))[0].h, []);

// Members, and admins without MFA, cannot read the queue or approve.
await assert.rejects(as(member, "aal2", "select public.headline_queue()"), /Verified admin access required/);
await assert.rejects(as(admin, "aal1", "select public.headline_queue()"), /Verified admin access required/);
await assert.rejects(as(null, null, "select public.headline_queue()"), /permission denied|Verified admin/);
await assert.rejects(as(member, "aal2", "select * from private.home_headlines"), /permission denied/);

// Draft windows are judged against the real clock in the queue and in review; the fixture's games are
// dated, so widen the windows before reading the queue or it shrinks as those dates pass.
await db.exec(`update private.home_headlines set publish_until = now() + interval '1 day'`);
const queue = (await as(admin, "aal2", "select public.headline_queue() q"))[0].q;
assert.equal(queue.length, rows.length);
assert.ok(queue.every((r) => !("created_by" in r) && !("reviewed_by" in r)));
const scorer = queue.find((r) => r.headline.startsWith("Fixture Scorer"));
const upset = queue.find((r) => r.headline.startsWith("Upset"));
await as(admin, "aal2", "select public.headline_review($1, 'approve', $2, null)", [scorer.id, "Fixture Scorer drops 34 on CCC"]);
await as(admin, "aal2", "select public.headline_review($1, 'reject')", [upset.id]);
await assert.rejects(as(admin, "aal2", "select public.headline_review($1, 'publish')", [scorer.id]), /Unknown action/);
await assert.rejects(as(admin, "aal2", "select public.headline_review($1, 'approve', 'short')", [scorer.id]), /check constraint/);

let home = (await as(null, null, "select public.home_headlines() h"))[0].h;
assert.equal(home.length, 1);
assert.equal(home[0].headline, "Fixture Scorer drops 34 on CCC");
assert.equal(home[0].athlete_id, "1001");
assert.equal(home[0].link, "/nba/games/x", "a headline links to its game's room, not the desk");
assert.deepEqual(Object.keys(home[0]).sort(), ["athlete_id", "dek", "event_at", "headline", "id", "kind", "link", "opp_abbr", "opp_id", "player", "publish_until", "source_url", "sport", "team_abbr", "team_id"].sort());

// A hand-written headline needs a source, stays a draft until approved, and runs at most 7 days.
await assert.rejects(as(admin, "aal2", "select public.headline_create($1)", [{ headline: "Fixture boxer wins the title", sport: "other" }]), /custom_source/);
await assert.rejects(as(admin, "aal2", "select public.headline_create($1)", [{ headline: "Fixture boxer wins the title", source_url: "https://example.com/fight", hours: 500 }]), /7 days/);
await assert.rejects(as(admin, "aal2", "select public.headline_create($1)", [{ headline: "Fixture boxer wins the title", source_url: "https://example.com/fight", link: "https://elsewhere.example" }]), /check constraint/);
await assert.rejects(as(member, "aal2", "select public.headline_create($1)", [{ headline: "Fixture boxer wins the title", source_url: "https://example.com/fight" }]), /Verified admin/);
const custom = (await as(admin, "aal2", "select public.headline_create($1) c", [{ headline: "Fixture boxer wins the title", dek: "By decision.", source_url: "https://example.com/fight", hours: 24 }]))[0].c;
assert.equal(custom.status, "draft");
assert.equal((await as(null, null, "select public.home_headlines() h"))[0].h.length, 1);
await as(admin, "aal2", "select public.headline_review($1, 'approve')", [custom.id]);
home = (await as(null, null, "select public.home_headlines() h"))[0].h;
assert.equal(home[0].headline, "Fixture boxer wins the title", "hand-written headlines lead");
assert.equal(home[0].source_url, "https://example.com/fight");
const cutoff = home[0].publish_until;
const duration = (await db.query(
  "select extract(epoch from (publish_until-reviewed_at))::int as seconds from private.home_headlines where id=$1",
  [custom.id],
)).rows[0].seconds;
assert.equal(duration, 86400);
await as(admin, "aal2", "select public.headline_review($1, 'approve', $2)", [custom.id, "Fixture boxer first to win three titles"]);
assert.equal((await as(null, null, "select public.home_headlines() h"))[0].h[0].publish_until, cutoff);

// Taking one down, and the window closing, both remove it from Home.
await as(admin, "aal2", "select public.headline_review($1, 'reject')", [custom.id]);
await assert.rejects(as(admin, "aal2", "select public.headline_review($1, 'approve')", [custom.id]), /taken down/);
await db.exec(`update private.home_headlines set publish_until = now() - interval '1 minute' where status = 'approved'`);
assert.deepEqual((await as(null, null, "select public.home_headlines() h"))[0].h, []);
// A past-window draft cannot be approved.
await assert.rejects(as(admin, "aal2", "select public.headline_review($1, 'approve')", [scorer.id]), /past its window/);

console.log(`PASS home headlines: ${drafted} drafts from synthetic finals; admin-only queue; approve, edit, reject, custom with source; Home shows approved only`);

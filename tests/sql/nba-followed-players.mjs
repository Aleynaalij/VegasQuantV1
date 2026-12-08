// Saved players and their alerts: own rows only, 50 max, known players only; ruled-out and
// line-move alerts through the notification emitter, members only, each sent once.
// Synthetic data. Run: node tests/sql/nba-followed-players.mjs
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const U = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const G = (n) => `00000000-0000-4000-8000-0000000000d${n}`;
await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;create schema auth;
create table auth.users(id uuid primary key,email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function private.age_member_allowed() returns boolean language sql as $$select true$$;
create function private.age_eligible(u uuid) returns boolean language sql as $$select true$$;
create table private.admin_users(user_id uuid);
create table private.memberships(user_id uuid,revoked_at timestamptz,starts_at timestamptz,expires_at timestamptz);
create table private.billing_subscriptions(user_id uuid,blocked boolean,paid_until timestamptz);
create function public.nba_name_key(t text) returns text language sql immutable as $$select lower(regexp_replace(coalesce(t,''),'[^a-zA-Z]','','g'))$$;
create table public.nba_games(id uuid primary key,away_team text,home_team text,tipoff timestamptz);
create table public.nba_player_results(game_id uuid,athlete_id text,team text,primary key(game_id,athlete_id));
create table public.nba_observations(id serial,game_id uuid,kind text,recorded_at timestamptz,payload jsonb);
create table public.notification_preferences(user_id uuid,disabled_types text[],constraint notification_preferences_types_check check(true));
create table public.notifications(recipient_id uuid,type text,message text,deep_link text,group_key text,unique(recipient_id,group_key),constraint notifications_type_check check(true),constraint notifications_deep_link_check check(true));
create table private.notification_events(recipient_id uuid,event_key text,primary key(recipient_id,event_key));
create function private.emit_notification(p_recipient uuid,p_actor uuid,p_type text,p_key text,p_content uuid default null,p_post uuid default null,p_comment uuid default null,p_message text default '',p_link text default '/notifications') returns uuid
language plpgsql as $$declare importance text;begin
 importance:=case when p_type in ('pick') then 'high' else 'low' end;
 insert into private.notification_events values(p_recipient,p_key) on conflict do nothing;
 if not found then return null;end if;
 -- Production grouping (social_notification_system): high-priority events share a row per type, content and minute.
 insert into public.notifications values(p_recipient,p_type,p_message||' ['||importance||']',p_link,
  case when importance='low' then p_key else p_type||':'||coalesce(p_post,p_content,p_recipient)::text||':'||floor(extract(epoch from now())/60)::text end)
 on conflict(recipient_id,group_key) do update set message=excluded.message,deep_link=excluded.deep_link;
 return gen_random_uuid();end$$;
insert into auth.users values('${U(1)}',now()),('${U(2)}',now()),('${U(3)}',now());
insert into private.memberships values('${U(1)}',null,now()-interval '1 day',now()+interval '30 days'),('${U(2)}',null,now()-interval '60 days',now()-interval '1 day');
insert into public.nba_games values('${G(1)}','Away','Home',now()-interval '3 days'),('${G(2)}','Home','Rival',now()+interval '5 hours'),('${G(3)}','Away','Other',now()+interval '6 hours');
insert into public.nba_player_results values('${G(1)}','101','Home'),('${G(1)}','102','Away');`);
await db.exec(
  fs.readFileSync(
    "supabase/migrations/20261208050000_nba_followed_players.sql",
    "utf8",
  ),
);
await db.exec(
  `grant usage on schema public, auth to authenticated; grant execute on function auth.uid() to authenticated;`,
);

// Follows: own rows, known players only.
const as = async (uid, sql, params) => {
  await db.exec(
    `set role authenticated; select set_config('test.uid','${uid}',false);`,
  );
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec(`reset role;`);
  }
};
await as(
  U(1),
  `insert into public.nba_followed_players(athlete_id,player) values('101',' Sample Guard ')`,
);
await as(
  U(2),
  `insert into public.nba_followed_players(athlete_id,player) values('101','Sample Guard')`,
);
await as(
  U(3),
  `insert into public.nba_followed_players(athlete_id,player) values('102','Sample Wing')`,
);
await assert.rejects(
  as(
    U(1),
    `insert into public.nba_followed_players(athlete_id,player) values('999','Nobody Here')`,
  ),
  /Unknown player/,
);
await assert.rejects(
  as(
    U(1),
    `insert into public.nba_followed_players(user_id,athlete_id,player) values('${U(3)}','102','Sample Wing')`,
  ),
  /row-level security/,
);
assert.deepEqual(
  (await as(U(1), `select athlete_id, player from public.nba_followed_players`))
    .rows,
  [{ athlete_id: "101", player: "Sample Guard" }],
);
await as(
  U(1),
  `delete from public.nba_followed_players where user_id='${U(3)}'`,
); // not his: no effect
assert.equal(
  (await db.query(`select count(*)::int n from public.nba_followed_players`))
    .rows[0].n,
  3,
);
assert.equal(
  (
    await as(U(1), `select count(*)::int n from public.nba_observations`).catch(
      () => ({ rows: [{ n: -1 }] }),
    )
  ).rows[0].n,
  -1,
); // no grant

// Injury report and FanDuel quotes for tonight's game G2 (Home vs Rival).
const prop = (
  h,
  point,
  market = "player_points",
  book = "FanDuel",
  who = "Sample Guard",
) =>
  `('${G(2)}','prop',now()-interval '${h} hours','${JSON.stringify({
    book,
    market,
    outcomes: [
      { name: "Over", description: who, point, price: -110 },
      { name: "Under", description: who, point, price: -110 },
    ],
  })}')`;
await db.exec(`insert into public.nba_observations(game_id,kind,recorded_at,payload) values
 ${prop(10, 20.5)}, ${prop(5, 21)}, ${prop(1, 21.5)},
 ${prop(8, 7.5, "player_rebounds")}, ${prop(1, 8, "player_rebounds")},
 ${prop(1, 30.5, "player_points", "DraftKings")},
 ('${G(2)}','injury',now()-interval '3 hours','{"player":"Sample Guard","team":"Home","status":"Day-To-Day","injury":"Knee"}'),
 ('${G(3)}','injury',now()-interval '1 hours','{"player":"Sample Wing","team":"Away","status":"Day-To-Day","injury":"Ankle"}');`);
const sweep = async () =>
  (await db.query(`select private.nba_player_alerts() n`)).rows[0].n;

// Only the member is alerted, and only for the points line that moved a full point.
assert.equal(await sweep(), 1);
let notes = (
  await db.query(
    `select recipient_id, type, message, deep_link from public.notifications`,
  )
).rows;
assert.deepEqual(notes, [
  {
    recipient_id: U(1),
    type: "player",
    message:
      "Sample Guard points line vs Rival moved 20.5 → 21.5 at FanDuel. A price move, not a pick. [high]",
    deep_link: `/nba/props/player?game=${G(2)}&athlete=101`,
  },
]);
assert.equal(await sweep(), 0); // sent once

// Ruled out later: one alert, once. Another move to a new line alerts again.
await db.exec(`insert into public.nba_observations(game_id,kind,recorded_at,payload) values
 ('${G(2)}','injury',now(),'{"player":"Sample Guard","team":"Home","status":"Out","injury":"Knee"}'), ${prop(0, 23.5)};`);
assert.equal(await sweep(), 2);
notes = (
  await db.query(`select message from public.notifications order by message`)
).rows.map((r) => r.message);
assert.ok(
  notes.includes(
    "Sample Guard is ruled out vs Rival (Knee). Injury report, not a pick. [high]",
  ),
);
assert.ok(notes.some((m) => m.includes("20.5 → 23.5")));
assert.equal(notes.length, 3); // separate alerts in one sweep never merge into one notification
assert.equal(await sweep(), 0);
// Not a member any more: nothing new.
await db.exec(
  `update private.memberships set expires_at=now()-interval '1 minute' where user_id='${U(1)}'; insert into public.nba_observations(game_id,kind,recorded_at,payload) values ${prop(0, 25.5)};`,
);
assert.equal(await sweep(), 0);

// 50 at most.
await db.exec(
  `insert into public.nba_player_results select '${G(1)}', (200+i)::text, 'Home' from generate_series(1,60) i;`,
);
for (let i = 1; i <= 49; i++)
  await as(
    U(1),
    `insert into public.nba_followed_players(athlete_id,player) values('${200 + i}','Player ${i}')`,
  );
await assert.rejects(
  as(
    U(1),
    `insert into public.nba_followed_players(athlete_id,player) values('260','Player 60')`,
  ),
  /limit/,
);

const g = (
  await db.query(`select has_function_privilege('authenticated','private.nba_player_alerts()','execute') a,
 has_table_privilege('anon','public.nba_followed_players','select') b, has_table_privilege('authenticated','public.nba_followed_players','update') c`)
).rows[0];
assert.deepEqual(g, { a: false, b: false, c: false });
console.log("nba-followed-players: ok");

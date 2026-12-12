import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const id = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;create schema auth;
grant usage on schema private to authenticated;
create function auth.uid()returns uuid language sql as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
create function private.has_membership()returns boolean language sql as $$select current_setting('app.member',true)='yes'$$;
create function private.age_member_allowed()returns boolean language sql as $$select current_setting('app.age',true)='yes'$$;
create table private.soccer_model_matches(espn_id text primary key,kickoff timestamptz,home text,away text,hg int,ag int);
create table public.sports_games(id uuid,sport text,start_time timestamptz,payload jsonb,provider_id text);
insert into public.sports_games(id,sport,start_time,payload) values('${id}','soccer',now()+interval '1 hour','{"status":"STATUS_SCHEDULED","start_time_tbd":false,"completed":false,"home":{"name":"A","provider_id":"1"},"away":{"name":"C","provider_id":"3"}}');
insert into private.soccer_model_matches values ('111111',date_trunc('day',now())-interval '1 day','A','B',0,0),('222222',now()-interval '2 days','B','C',1,0);`);
await db.exec(
  readFileSync(
    "supabase/migrations/20261212200000_epl_player_form.sql",
    "utf8",
  ),
);
const read = async () =>
  (await db.query("select public.epl_player_form($1) as r", [id])).rows[0].r;
const kickoff = (
  await db.query(
    "select kickoff from private.soccer_model_matches where espn_id='111111'",
  )
).rows[0].kickoff;
const save = async (hg) =>
  (
    await db.query("select public.epl_form_save($1::jsonb) n", [
      JSON.stringify([
        {
          event: "111111",
          kickoff,
          home: "A",
          away: "B",
          hg,
          ag: 0,
          players: Array.from({ length: 22 }, (_, i) => ({
            club: i < 11 ? "1" : "2",
            id: String(i),
          })),
        },
      ]),
    ])
  ).rows[0].n;
await db.exec("set role service_role");
assert.equal(await save(2), 0);
assert.equal(await save(0), 1);
assert.equal(await save(0), 0);
assert.deepEqual(
  (await db.query("select public.epl_form_missing() r")).rows[0].r,
  ["222222"],
);
await db.exec("set role anon");
await assert.rejects(read, { code: "42501" });
await db.exec("set role authenticated");
await assert.rejects(read, { code: "42501" });
await db.exec(`set app.uid='${id}';set app.member='yes'`);
await assert.rejects(read, { code: "42501" });
await db.exec("set app.age='yes'");
await assert.rejects(() => save(0), { code: "42501" });
await assert.rejects(db.query("select * from private.epl_appearances"), {
  code: "42501",
});
const log = await read();
assert.equal(log.length, 2);
assert.equal(log[0].players.length, 11);
assert.equal(log[1].players, null);
await db.exec(`reset role;insert into public.sports_games(sport,start_time,payload,provider_id) values ('soccer',now()-interval '1 day','{"completed":true,"away":{"provider_id":"1"}}','999999');set role authenticated;`);
assert.equal((await read()).length,1);
await db.exec("set app.member='no'");
await assert.rejects(read, { code: "42501" });
await db.exec(
  "reset role;update public.sports_games set start_time=now();set role authenticated;set app.member='yes'",
);
assert.deepEqual(await read(), []);
await db.close();

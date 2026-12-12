import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const db = new PGlite();
await db.exec(`create role anon; create role authenticated;create role service_role;create schema private;create schema auth;
grant usage on schema private to authenticated;
create function auth.uid()returns uuid language sql as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
create function private.has_membership()returns boolean language sql as $$select current_setting('app.member',true)='yes'$$;
create function private.age_member_allowed()returns boolean language sql as $$select current_setting('app.age',true)='yes'$$;
create table private.soccer_model_matches(espn_id text,kickoff timestamptz,home text,away text,hg int,ag int,hs int,as_ int,hst int,ast int,red boolean,home_xi text[]);
insert into private.soccer_model_matches select '1',now()-d*interval '1 day','A','B',0,1,null,null,null,null,false,array['private'] from unnest(array[1,-1,1300]) d;`);
await db.exec(
  readFileSync("supabase/migrations/20261212190000_epl_research.sql", "utf8"),
);
const read = () => db.query("select public.epl_results_v1() as r");
await db.exec("set role anon");
await assert.rejects(read, /permission denied/);
await db.exec("set role authenticated");
await assert.rejects(read, { code: "42501" });
await db.exec(
  "set app.uid='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';set app.member='yes'",
);
await assert.rejects(read, { code: "42501" });
await db.exec("set app.age='yes'");
await assert.rejects(
  db.query("select * from private.soccer_model_matches"),
  /permission denied/,
);
const rows = (await read()).rows[0].r;
assert.equal(rows.length, 1);
assert.deepEqual(rows[0].slice(1), [
  "A",
  "B",
  0,
  1,
  null,
  null,
  null,
  null,
  false,
]);
await db.exec("set app.member='no'");
await assert.rejects(read, { code: "42501" });
await db.close();
console.log("EPL results access and allowlist passed");

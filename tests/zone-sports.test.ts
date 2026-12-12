import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { isZoneSport, zoneSportKeys, zoneSportLabel } from "../src/lib/zone-sports";
import { isSport, liveSports } from "../src/lib/sports";

test("Zone offers all seven real desks without changing the shared sports contract", () => {
  assert.deepEqual(zoneSportKeys(), ["nfl", "nba", "nhl", "ncaab", "soccer", "ufc", "boxing"]);
  assert.deepEqual(zoneSportKeys().slice(4).map(zoneSportLabel), ["Soccer", "UFC", "Boxing"]);
  for (const key of ["soccer", "ufc", "boxing"]) {
    assert.equal(isZoneSport(key), true);
    assert.equal(isSport(key), false);
    assert.equal(isZoneSport(key, true), false);
  }
  assert.deepEqual(zoneSportKeys(true), liveSports());
  for (const value of ["__proto__", "constructor", "live", "mlb", "all", null]) {
    assert.equal(isZoneSport(value), false);
  }
});

test("Zone constraint expansion keeps legacy posts and user ownership protection", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role fixture_member;
      create table public.community_posts (
        id integer primary key,
        owner text not null,
        sport text not null,
        constraint community_posts_sport_check check (sport in ('nfl','nba','nhl','ncaab'))
      );
      insert into public.community_posts values (1,'fixture_member','nhl');
      alter table public.community_posts enable row level security;
      grant select, insert on public.community_posts to fixture_member;
      create policy my_posts on public.community_posts to fixture_member using (owner=current_user) with check (owner=current_user);
    `);
    await db.exec(readFileSync("supabase/migrations/20261212235500_community_zone_sports.sql", "utf8"));
    await db.exec("set role fixture_member");
    for (const [i, key] of ["soccer", "ufc", "boxing"].entries()) {
      await db.query("insert into community_posts values ($1, 'fixture_member', $2)", [i + 2, key]);
    }
    await assert.rejects(db.query("insert into community_posts values (5,'fixture_member','all')"), /community_posts_sport_check/);
    await assert.rejects(db.query("insert into community_posts values (6,'someone_else','boxing')"), /row-level security/);
    const rows = await db.query("select sport from community_posts order by id");
    assert.deepEqual(rows.rows, [{ sport: "nhl" }, { sport: "soccer" }, { sport: "ufc" }, { sport: "boxing" }]);
  } finally {
    await db.close();
  }
});

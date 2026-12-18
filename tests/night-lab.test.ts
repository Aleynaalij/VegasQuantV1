import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

test("NBA lab SQL • session, user, verified factor, roster and read-only privileges", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
 create role anon;
 create role service_role;
 create role authenticated;
 create schema auth;
 create function auth.jwt() returns jsonb language sql stable as $$select current_setting('request.jwt.claims')::jsonb$$;
 create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
 create table auth.users(id uuid primary key,email text,is_anonymous boolean default false,phone text,email_confirmed_at timestamptz default now(),deleted_at timestamptz,banned_until timestamptz);
 create table auth.sessions(id uuid primary key,user_id uuid,aal text,not_after timestamptz,factor_id uuid);
 create table auth.mfa_factors(id uuid primary key,user_id uuid,status text,factor_type text);
 `);
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  const sessions = ids.map(() => randomUUID());
  for (const [i, name] of ["owner", "reviewer", "member"].entries()) {
    const f = randomUUID();
    await db.query("insert into auth.users(id,email) values ($1,$2)", [
      ids[i],
      name + "@nba-guard.invalid",
    ]);
    await db.query("insert into auth.sessions values($1,$2,'aal2',null,$3)", [
      sessions[i],
      ids[i],
      f,
    ]);
    await db.query(
      "insert into auth.mfa_factors values ($1,$2,'verified','totp')",
      [f, ids[i]],
    );
  }
  const sql = readFileSync("scripts/night/guard/access.sql", "utf8");
  await db.exec(
    "insert into auth.users(id,email) values(gen_random_uuid(),'extra@example.invalid')",
  );
  await assert.rejects(db.exec(sql), /Unreviewed lab inventory/);
  await db.exec(
    "rollback; delete from auth.users where email='extra@example.invalid'",
  );
  await db.exec(sql);
  async function check(i = 0, aal = "aal2", sid = sessions[i]) {
    await db.query("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify({ sub: ids[i], aal, session_id: sid }),
    ]);
    await db.exec("set role authenticated");
    try {
      return (
        await db.query<{ ok: boolean }>("select public.nba_guard_access() ok")
      ).rows[0].ok;
    } finally {
      await db.exec("reset role");
    }
  }
  assert.equal(await check(), true);
  assert.equal(await check(1), false);
  assert.equal(await check(2), false);
  assert.equal(await check(0, "aal1"), false);
  assert.equal(await check(0, "aal2", sessions[1]), false);
  for (const role of ["anon", "service_role", "authenticated"]) {
    await db.exec("set role " + role);
    if (role !== "authenticated")
      await assert.rejects(
        db.query("select public.nba_guard_access()"),
        /permission denied/,
      );
    await assert.rejects(
      db.query("select * from nba_lab.roster"),
      /permission denied/,
    );
    await assert.rejects(
      db.query("delete from nba_lab.roster"),
      /permission denied/,
    );
    await db.exec("reset role");
  }
  for (const change of [
    "insert into auth.users(id,email) values(gen_random_uuid(),'extra@example.invalid')",
    "update auth.users set phone='unreviewed'",
    "update auth.users set banned_until=now()+interval '1 hour'",
    "update auth.sessions set not_after=now()",
    "update auth.sessions set aal='aal1'",
    "update auth.mfa_factors set status='unverified'",
    "delete from auth.sessions",
    "delete from auth.users where email='owner@nba-guard.invalid'",
  ]) {
    await db.exec("begin;" + change);
    assert.equal(await check(), false, change);
    await db.exec("rollback");
  }
  assert.equal(await check(), true);
});

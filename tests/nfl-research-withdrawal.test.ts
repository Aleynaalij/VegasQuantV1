import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { canBuildWith } from "../src/lib/parlay-builder";
import {
  researchWithdrawalStatus,
  type WithdrawalRow,
} from "../src/lib/research-withdrawal";
import type { PublishedLeg } from "../src/lib/parlay-builder";

test("pregame research withdrawal preserves original release and blocks new actions", async () => {
  const db = new PGlite();
  const game = "11111111-1111-4111-8111-111111111111";
  const other = "22222222-2222-4222-8222-222222222222";
  const release = "33333333-3333-4333-8333-333333333333";
  const key = "candidate:" + release + ":1";
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema private;
      create function private.age_member_allowed() returns boolean language sql stable as $$select coalesce(current_setting('test.age',true),'')='yes'$$;
      grant usage on schema private to authenticated;
      create function private.immutable() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
      create function private.is_research_release(jsonb) returns boolean language sql as $$select $1='[{"research":true}]'::jsonb$$;
      create table games(id uuid primary key,sport text,kickoff_tbd bool,kickoff timestamptz);
      create table candidate_releases(id uuid primary key,candidates jsonb);
      create table private.nfl_selection_gate_decisions(entity text,entity_id uuid,accepted bool);
      create table fixture_legs(leg_key text primary key, release_id uuid,game_id uuid,kind text,expires_at timestamptz,result text,market text);
      create view published_legs with(security_invoker=true) as select * from fixture_legs;
      grant select on candidate_releases, fixture_legs, published_legs, games to authenticated;
      alter table candidate_releases enable row level security;
      create policy visible on candidate_releases for select to authenticated using(private.age_member_allowed());
      create table leg_tails(leg_key text);
      create table member_parlays(leg_keys text[]);
      grant insert on leg_tails to authenticated;
      insert into games values ('${game}','NFL',false,now()+interval '1 day'), ('${other}','NFL',false,now()+interval '1 day');
      insert into candidate_releases values ('${release}','[{"research":true}]');
      insert into private.nfl_selection_gate_decisions values ('research_board','${release}',true);
      insert into fixture_legs values ('${key}','${release}','${game}','RESEARCH',now()+interval '1 hour',null,'Original research'),
       ('official:test',null,'${game}','OFFICIAL',now()+interval '1 hour',null,'Original official'),
       ('another','${release}','${game}','RESEARCH',now()+interval '1 hour',null,'Another research');
      insert into leg_tails values ('${key}');
      insert into member_parlays values (array['${key}','another']);
    `);
    await db.exec(
      readFileSync(
        "scripts/operations/nfl-research-withdrawal-schema.sql",
        "utf8",
      ),
    );
    const insert = (k = key, g = game) =>
      db.query(
        "insert into nfl_research_withdrawals(leg_key,release_id,game_id,reason) values ($1,$2,$3,'Verified pregame availability change')",
        [k, release, g],
      );
    await assert.rejects(insert(key, other), /Only active/);
    await assert.rejects(insert("official:test"), /Only active/);
    await db.exec("set role authenticated; set test.age='yes'");
    await assert.rejects(insert(), /permission denied/);
    await db.exec("reset role");
    await insert();
    await assert.rejects(insert(), /duplicate key/);
    await assert.rejects(
      db.exec("update nfl_research_withdrawals set reason='changed reason'"),
      /immutable/,
    );
    await assert.rejects(
      db.exec("delete from nfl_research_withdrawals"),
      /immutable/,
    );
    const rows = (
      await db.query<{
        leg_key: string;
        research_withdrawn_at: string | null;
        market: string;
      }>(
        "select leg_key,research_withdrawn_at,market from published_legs order by leg_key",
      )
    ).rows;
    assert.equal(rows.length, 3);
    assert.ok(rows.find((r) => r.leg_key === key)?.research_withdrawn_at);
    assert.equal(
      rows.find((r) => r.leg_key === key)?.market,
      "Original research",
    );
    assert.equal(
      rows.filter((r) => r.research_withdrawn_at === null).length,
      2,
    );
    await db.exec("set role authenticated; set test.age='no'");
    assert.equal(
      (await db.query("select * from nfl_research_withdrawals")).rows.length,
      0,
    );
    await db.exec("set test.age='yes'");
    assert.equal(
      (await db.query("select * from nfl_research_withdrawals")).rows.length,
      1,
    );
    await assert.rejects(
      db.query("insert into leg_tails values ($1)", [key]),
      /withdrawn/,
    );
    await db.exec("reset role");
    await assert.rejects(
      db.query("insert into member_parlays values (array[$1,'another'])", [
        key,
      ]),
      /withdrawn/,
    );
    assert.equal((await db.query("select * from leg_tails")).rows.length, 1);
    assert.equal(
      (await db.query("select * from member_parlays")).rows.length,
      1,
    );
    await db.exec("update games set kickoff=now()-interval '1 minute'");
    await assert.rejects(insert("another"), /Only active/);
  } finally {
    await db.close();
  }
});

test("withdrawn research cannot be restored into a draft even before expiry", () => {
  const leg = {
    leg_key: "one",
    name: "Fixture QB",
    market: "Full game · 200+ passing yards",
    game_id: "game",
    expires_at: "2026-12-25T00:00:00Z",
    result: null,
  } as PublishedLeg;
  const clock = Date.parse("2026-12-24T22:00:00Z");
  assert.equal(canBuildWith(leg, clock), true);
  assert.equal(
    canBuildWith(
      { ...leg, research_withdrawn_at: "2026-12-24T21:59:00Z" },
      clock,
    ),
    false,
  );
});

test("original release status uses exact leg keys and fails closed on missing or incomplete rows", () => {
  const first = "candidate:release:1";
  const second = "candidate:release:2";
  const rows: WithdrawalRow[] = [
    {
      leg_key: first,
      kind: "RESEARCH",
      research_withdrawn_at: "2026-12-24T19:00:00Z",
      research_withdrawal_reason: "Verified pregame correction",
    },
    {
      leg_key: second,
      kind: "RESEARCH",
      research_withdrawn_at: null,
      research_withdrawal_reason: null,
    },
  ];
  assert.deepEqual(researchWithdrawalStatus(rows, first), {
    state: "withdrawn",
    reason: "Verified pregame correction",
  });
  assert.deepEqual(researchWithdrawalStatus(rows, second), { state: "active" });
  assert.deepEqual(researchWithdrawalStatus(rows, "candidate:other:1"), {
    state: "unavailable",
  });
  assert.deepEqual(researchWithdrawalStatus(null, first), {
    state: "unavailable",
  });
  assert.deepEqual(researchWithdrawalStatus([], first), {
    state: "unavailable",
  });
  assert.deepEqual(researchWithdrawalStatus([...rows, rows[1]], second), {
    state: "unavailable",
  });
  assert.deepEqual(
    researchWithdrawalStatus([{ ...rows[1], kind: "SINGLE" }], second),
    { state: "unavailable" },
  );
  assert.deepEqual(
    researchWithdrawalStatus(
      [{ ...rows[1], research_withdrawal_reason: "Inconsistent status" }],
      second,
    ),
    { state: "unavailable" },
  );
  assert.deepEqual(
    researchWithdrawalStatus(
      [{ leg_key: second, kind: "RESEARCH" } as WithdrawalRow],
      second,
    ),
    { state: "unavailable" },
  );
});

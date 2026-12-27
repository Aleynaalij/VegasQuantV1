import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
await db.exec(`
create role anon;create role authenticated;create schema private;create schema auth;
grant usage on schema public,private,auth to authenticated,anon;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function private.has_membership() returns boolean language sql stable as $$
 select coalesce(current_setting('test.member',true),'')='yes' and coalesce(current_setting('test.age',true),'')='verified'
$$;
create function private.nfl_gate_number(x jsonb) returns numeric language sql immutable as $$ select case when jsonb_typeof(x)='number' then (x#>>'{}')::numeric else null end $$;
create function private.nfl_gate_time(x text) returns timestamptz language sql stable as $$select x::timestamptz$$;
create function private.is_research_release(x jsonb) returns boolean language sql immutable as $$select not exists(select 1 from jsonb_array_elements(x) c where c->>'research'<>'true' or c->>'analysis_kind'<>'RESEARCH_BOARD')$$;
create table games(id uuid primary key,sport text,kickoff timestamptz,kickoff_tbd boolean);
create table candidate_releases(id uuid primary key,candidates jsonb,created_at timestamptz,expires_at timestamptz);
create table private.nfl_selection_gate_decisions(entity text,entity_id uuid,accepted boolean,evidence jsonb);
create table nfl_research_withdrawals(leg_key text primary key);
create table source_observations(id uuid primary key,game_id uuid,kind text,observed_at timestamptz,recorded_at timestamptz,payload jsonb,source text,fingerprint text);
create view published_legs as select 'candidate:'||r.id::text||':'||c.i as leg_key,r.id release_id,c.i::int leg_index,
 (c.v->>'game_id')::uuid game_id,'RESEARCH'::text kind,null::text result,r.expires_at,c.v->>'name' name,
 c.v->>'market' market,c.v->>'quote' quote,c.v->>'quote_observed_at' quote_observed_at,(c.v->>'odds')::numeric odds
 from candidate_releases r cross join lateral jsonb_array_elements(candidates) with ordinality c(v,i);
-- Tables are RLS protected and not directly readable by members.
alter table candidate_releases enable row level security;
alter table source_observations enable row level security;
`);
await db.exec(
  fs.readFileSync(
    new URL("../../scripts/proposals/nfl-today-context.sql", import.meta.url),
    "utf8",
  ),
);
const rid = "11111111-1111-4111-8111-111111111111",
  gid = "22222222-2222-4222-8222-222222222222";
const oid = "33333333-3333-4333-8333-333333333333",
  user = "44444444-4444-4444-8444-444444444444";
const key = (i) => `candidate:${rid}:${i}`,
  observed = new Date(Date.now() - 120000).toISOString();
const candidate = (market) => ({
  game_id: gid,
  name: "Fixture Player",
  market,
  quote: "FanDuel -200",
  book: "FanDuel",
  odds: -200,
  quote_observed_at: observed,
  research: true,
  analysis_kind: "RESEARCH_BOARD",
  secret: "NEVER_EXPOSE",
  research_evidence: {
    cleared: 5,
    sample: 5,
    edge_points: 99,
    scouting: {
      volume: 6.2,
      hold: false,
      risky: false,
      availability: null,
      availabilityFresh: true,
      evidenceCount: 4,
      matchup: { rank: 30, of: 32, games: 14, allowed: 78 },
      comparableSample: 5,
      comparableCleared: 5,
      secret: "NEVER_EXPOSE",
    },
  },
});
const candidates = [
  candidate("Full game · 5+ receptions"),
  candidate("Full game · 40+ receiving yards"),
  candidate("Full game · 6+ receptions"),
];
await db.query(
  "insert into games values($1,'nfl',now()+interval '1 hour',false)",
  [gid],
);
await db.query(
  "insert into candidate_releases select $1,$2::jsonb,now()-interval '30 seconds',kickoff from games",
  [rid, JSON.stringify(candidates)],
);
await db.query(
  "insert into private.nfl_selection_gate_decisions values('research_board',$1,true,$2::jsonb)",
  [rid, JSON.stringify(candidates)],
);
const outcomes = [
  { description: "Fixture Player", name: "Over", point: 4.5, price: -200 },
  { description: "Fixture Player", name: "Over", point: 5.5, price: -200 },
];
await db.query(
  "insert into source_observations values($1,$2,'odds',$3,now()-interval '60 seconds',$4::jsonb,'https://example.test/quote',$5)",
  [
    oid,
    gid,
    observed,
    JSON.stringify({ book: "FanDuel", market: "player_receptions", outcomes }),
    "a".repeat(64),
  ],
);
const invoke = async (
  keys,
  member = true,
  uid = user,
  age = "verified",
  role = "authenticated",
) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role " + role);
    for (const [k, v] of Object.entries({
      "request.jwt.claim.sub": uid,
      "test.member": member ? "yes" : "no",
      "test.age": age,
    }))
      await tx.query("select set_config($1,$2,true)", [k, v]);
    return (
      await tx.query(
        "select public.member_nfl_today_context_v1($1::text[]) result",
        [keys],
      )
    ).rows[0].result;
  });
await assert.rejects(
  invoke([key(1)], true, user, "verified", "anon"),
  /permission denied/,
);
await assert.rejects(invoke([key(1)], true, ""), /Sign in/);
await assert.rejects(invoke([key(1)], false), /Sign in/);
await assert.rejects(invoke([key(1)], true, user, "underage"), /Sign in/);
await assert.rejects(
  db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select candidates from public.candidate_releases");
  }),
  /permission denied/,
);
await assert.rejects(invoke(["candidate:not-a-uuid:1"]), /32 exact/);
await assert.rejects(
  invoke(Array.from({ length: 33 }, () => key(1))),
  /32 exact/,
);
assert.deepEqual(await invoke([]), []);
const result = await invoke([key(1), key(2), key(3), key(1)]);
assert.equal(result.length, 3);
assert.deepEqual(
  result.map((x) => x.identity.legIndex),
  [1, 2, 3],
);
assert.equal(result[0].quoteMatchCount, 1);
assert.equal(result[1].quoteMatchCount, 0); // Same player, different market cannot inherit receipt.
assert.equal(result[2].quoteMatchCount, 1); // Same observation, exact separate threshold.
assert.equal(result[0].quoteReceipt.id, oid);
assert(!JSON.stringify(result).includes("NEVER_EXPOSE"));
assert(!JSON.stringify(result).includes("edge_points"));
assert(!JSON.stringify(result).includes("comparableCleared"));
assert.equal(result[0].scouting.matchup.rank, 30);
await db.query(
  "insert into source_observations select '66666666-6666-4666-8666-666666666666',game_id,kind,observed_at,now()-interval '20 seconds',jsonb_set(payload,'{outcomes}','[]'),source,fingerprint from source_observations",
);
assert.equal((await invoke([key(3)]))[0].quoteReceipt.isLatest, false); // Removal in newer market snapshot.
await db.query(
  "delete from source_observations where id='66666666-6666-4666-8666-666666666666'",
);
await db.query("insert into nfl_research_withdrawals values($1)", [key(1)]);
assert.deepEqual(
  (await invoke([key(1), key(3)])).map((x) => x.identity.legIndex),
  [3],
);
await db.query(
  "update source_observations set payload=jsonb_set(payload,'{outcomes}',payload->'outcomes'||jsonb_build_array(payload->'outcomes'->1)) where id=$1",
  [oid],
);
assert.equal((await invoke([key(3)]))[0].quoteMatchCount, 0); // Duplicate quote outcome ambiguous.
await db.query("update source_observations set payload=$1::jsonb", [
  JSON.stringify({ book: "FanDuel", market: "player_receptions", outcomes }),
]);
await db.query(
  "insert into source_observations select '55555555-5555-4555-8555-555555555555',game_id,kind,observed_at,recorded_at,payload,source,fingerprint from source_observations",
);
assert.equal((await invoke([key(3)]))[0].quoteMatchCount, 2);
assert.equal((await invoke([key(3)]))[0].quoteReceipt, null); // Never choose arbitrary receipt.
await db.query("update private.nfl_selection_gate_decisions set evidence='[]'");
assert.deepEqual(await invoke([key(2), key(3)]), []); // Accepted marker alone is insufficient.
await db.query(
  "update private.nfl_selection_gate_decisions set evidence=$1::jsonb",
  [JSON.stringify(candidates)],
);
await db.query("update games set kickoff_tbd=true");
assert.deepEqual(await invoke([key(3)]), []);
await db.query(
  "update games set kickoff_tbd=false,kickoff=now()-interval '1 second'",
);
assert.deepEqual(await invoke([key(3)]), []);
console.log(
  "PASS: member/age/guest denial; raw-table denial; bounded exact-key projection; market/threshold isolation; quote ambiguity; immutable gate evidence; withdrawal/TBD/kickoff controls.",
);
await db.close();

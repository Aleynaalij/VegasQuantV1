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
create table games(id uuid primary key,sport text,kickoff timestamptz,kickoff_tbd boolean,season integer default 2026,week integer default 16,home_abbreviation text default 'DET',away_abbreviation text default 'NYG');
create table leg_history(leg_key text,player_id text);
create table candidate_releases(id uuid primary key,candidates jsonb,created_at timestamptz,expires_at timestamptz);
create table private.nfl_selection_gate_decisions(entity text,entity_id uuid,accepted boolean,evidence jsonb);
create table leg_book_prices(leg_key text,book text,price numeric,point numeric,observed_at timestamptz,kickoff timestamptz,updated_at timestamptz);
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
// Actual batch is review diagnostics, not a typed intake fixture. All ranks are
// withheld because independent participant/stat completeness has not been established.
const actual = JSON.parse(fs.readFileSync(new URL("../../scripts/proposals/evidence/nfl-today-2026-12-28.json", import.meta.url), "utf8"));
assert.equal(actual.filter(x=>x.playerId).length,6);
assert.ok(actual.every(x=>x.status==="UNVERIFIED" && !x.matchup));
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
  "insert into games(id,sport,kickoff,kickoff_tbd) values($1,'nfl',now()+interval '1 hour',false)",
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
  "insert into source_observations values($1,$2,'odds',$3,now()-interval '60 seconds',$4::jsonb,'https://www.nfl.com/synthetic-fixture/quote',$5)",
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
await db.query(
  "insert into leg_book_prices select $1,'FanDuel',-200,5.5,$2,kickoff,now() from games",
  [key(3), observed],
);
await db.query(
  "insert into leg_book_prices select $1,'FanDuel',-200,4.5,$2,kickoff,now() from games",
  [key(1), observed],
);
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
assert.equal(result[0].quoteReceipt.sourceRecorded, true);
assert(!("sourceUrl" in result[0].quoteReceipt));
assert(!("injurySource" in result[0].scouting));
assert(!JSON.stringify(result).includes("NEVER_EXPOSE"));
assert(!JSON.stringify(result).includes("edge_points"));
assert(!JSON.stringify(result).includes("comparableCleared"));
assert.equal(result[0].scouting.matchup.rank, 30);

assert.equal(result[0].quoteReceipt.matchesCurrentPrice, true);
await db.query("update leg_book_prices set price=-250 where leg_key=$1", [
  key(3),
]);
assert.equal(
  (await invoke([key(3)]))[0].quoteReceipt.matchesCurrentPrice,
  false,
);
assert.equal(
  (await invoke([key(1)]))[0].quoteReceipt.matchesCurrentPrice,
  true,
);
await db.query("update leg_book_prices set price=-200 where leg_key=$1", [
  key(3),
]);
await db.query(
  "insert into source_observations select '77777777-7777-4777-8777-777777777777',game_id,kind,observed_at,recorded_at,jsonb_set(payload,'{outcomes}','[]'),source,fingerprint from source_observations",
);
assert.equal((await invoke([key(3)]))[0].quoteReceipt.isLatest, false);
await db.query(
  "delete from source_observations where id='77777777-7777-4777-8777-777777777777'",
);
const rawScouting = candidates[0].research_evidence.scouting;
candidates[0].research_evidence.scouting = {
  availability: { secret: "SECRET_NESTED" },
  injurySource: "https://user:SECRET_CREDENTIAL@www.nfl.com/injury",
  volume: { secret: "SECRET_VOLUME" },
  hold: { secret: "SECRET_HOLD" },
  risky: ["SECRET_RISKY"],
  matchup: { rank: { secret: "SECRET_RANK" }, of: 32, games: 14, allowed: 80 },
};
await db.query("update candidate_releases set candidates=$1::jsonb", [
  JSON.stringify(candidates),
]);
await db.query(
  "update private.nfl_selection_gate_decisions set evidence=$1::jsonb",
  [JSON.stringify(candidates)],
);
const malformed = (await invoke([key(1)]))[0];
assert(!JSON.stringify(malformed).includes("SECRET"));
assert.equal(malformed.scouting.availability, null);
assert.equal(malformed.scouting.volume, null);
assert.equal(malformed.scouting.hold, null);
assert.equal(malformed.scouting.matchup.rank, null);
for (const url of [
  "https://127.0.0.1/internal",
  "https://www.nfl.com/injury?api_key=SECRET",
  "https://private.internal/x",
  "https://github.com/private-repo/SYNTHETIC_SECRET",
  "https://raw.githubusercontent.com/private-repo/SYNTHETIC_SECRET",
  "https://user:SYNTHETIC_SECRET@www.nfl.com/injury",
  "https://www.nfl.com/synthetic%2FSECRET",
]) {
  await db.query("update source_observations set source=$1", [url]);
  const projected = (await invoke([key(1)]))[0];
  assert.equal(projected.quoteReceipt.sourceRecorded, true);
  assert(!("sourceUrl" in projected.quoteReceipt));
  assert(!("injurySource" in projected.scouting));
  assert.doesNotMatch(JSON.stringify(projected), /https:|SECRET|private-repo/);
}
for (const absent of [null, "", "http://example.test/", "https://example.test/" + "x".repeat(1200)]) {
  await db.query("update source_observations set source=$1", [absent]);
  assert.equal((await invoke([key(1)]))[0].quoteReceipt.sourceRecorded, false);
}
for (const status of ["Inactive", "OUT https://example.test/SYNTHETIC_SECRET"]) {
  candidates[0].research_evidence.scouting = { ...rawScouting, availability: status,
    injurySource: "https://github.com/private-repo/SYNTHETIC_SECRET" };
  await db.query("update candidate_releases set candidates=$1::jsonb", [JSON.stringify(candidates)]);
  await db.query("update private.nfl_selection_gate_decisions set evidence=$1::jsonb", [JSON.stringify(candidates)]);
  const projected = (await invoke([key(1)]))[0];
  assert.equal(projected.scouting.availability, status === "Inactive" ? "INACTIVE" : null);
  assert(!("injurySource" in projected.scouting));
  assert.doesNotMatch(JSON.stringify(projected), /https:|SYNTHETIC_SECRET/);
}
await db.query(
  "update source_observations set source='https://www.nfl.com/synthetic-fixture/quote'",
);
candidates[0].research_evidence.scouting = rawScouting;
await db.query("update candidate_releases set candidates=$1::jsonb", [
  JSON.stringify(candidates),
]);
await db.query(
  "update private.nfl_selection_gate_decisions set evidence=$1::jsonb",
  [JSON.stringify(candidates)],
);

await db.query(
  "insert into source_observations select '66666666-6666-4666-8666-666666666666',game_id,kind,observed_at,now()-interval '20 seconds',jsonb_set(payload,'{outcomes}','[]'),source,fingerprint from source_observations",
);
assert.equal((await invoke([key(3)]))[0].quoteReceipt.isLatest, false); // Removal in newer market snapshot.
await db.query(
  "delete from source_observations where id='66666666-6666-4666-8666-666666666666'",
);
// Complete private packet; only typed context leaves private schema.
const pastId = "77777777-7777-4777-8777-777777777777";
await db.query("insert into games(id,sport,kickoff,kickoff_tbd,week) values($1,'nfl',now()-interval '7 days',false,15)",[pastId]);
await db.query("insert into leg_history values($1,'00-0039139')",[key(1)]);
await db.query(`insert into private.nfl_today_matchup_evidence_v1
(leg_key,game_id,player_id,player,market,season,week,team,opponent,kickoff,
recorded_at,expires_at,rank,rank_games,allowed,recent_game_ids,recent_dates,recent_values,recent_opportunities,
comparable_game_ids,comparable_dates,comparable_values,comparable_opportunities,
availability,stats_sha,roster_sha,schedule_sha,legs_sha,packet)
select $1,id,'00-0039139','Fixture Player','Full game · 5+ receptions',2026,16,'DET','NYG',kickoff,
 now()-interval '1 minute',now()+interval '30 minutes',3,14,68.643,
 array[$2::uuid],array[(select kickoff from games where id=$2)],array[10],array[4],
 array[$2::uuid],array[(select kickoff from games where id=$2)],array[10],array[4],
 'UNKNOWN',repeat('a',64),repeat('b',64),repeat('c',64),repeat('d',64),
 '{"private":"SECRET https://example.test"}'::jsonb from games where id=$3`,[key(1),pastId,gid]);
// No projection from an unadmitted row, even with syntactically valid hashes.
assert.equal((await invoke([key(1)]))[0].verifiedMatchup,null);
await db.query(`update private.nfl_today_matchup_evidence_v1 x set packet=jsonb_build_object(
 'playerId',x.player_id,'gameId',x.game_id,'legKey',x.leg_key,'market',x.market,
 'receipts',jsonb_build_object('stats',x.stats_sha,'roster',x.roster_sha,'schedule',x.schedule_sha,'legs',x.legs_sha,'sourceManifest',repeat('e',64)),
 'recent',jsonb_build_array(jsonb_build_object('gameId',x.recent_game_ids[1],'date',x.recent_dates[1],
 'week',15,'playerId',x.player_id,'team','DET','opponent','NYG','final',true,'value',10,'opportunities',4)),
 'comparables',jsonb_build_array(jsonb_build_object('gameId',x.comparable_game_ids[1],'date',x.comparable_dates[1],
 'week',15,'playerId',x.player_id,'team','DET','opponent','NYG','final',true,'value',10,'opportunities',4)))`);
await db.query(`insert into private.nfl_today_reviewed_packets_v1 select leg_key,recorded_at,now(),repeat('e',64),to_jsonb(x) from private.nfl_today_matchup_evidence_v1 x`);
const bound = (await invoke([key(1)]))[0].verifiedMatchup;
assert.equal(bound.rank,3);
assert.equal(bound.comparableValues[0],10);
assert.doesNotMatch(JSON.stringify(bound), /SECRET|https:|0039139/);
assert.equal((await invoke([key(3)]))[0].verifiedMatchup,null);
await db.query("update leg_history set player_id='00-0040715'");
assert.equal((await invoke([key(1)]))[0].verifiedMatchup,null);
await db.query("update leg_history set player_id='00-0039139'");
await db.query("update private.nfl_today_matchup_evidence_v1 set comparable_game_ids=array[game_id]");
assert.equal((await invoke([key(1)]))[0].verifiedMatchup,null);
await db.query("update private.nfl_today_matchup_evidence_v1 set comparable_game_ids=array[$1::uuid]",[pastId]);
// Valid alternate same-week canonical game, but wrong athlete/team and forged packet.
const otherPast="88888888-8888-4888-8888-888888888888";
await db.query("insert into games(id,sport,kickoff,kickoff_tbd,week,home_abbreviation,away_abbreviation) values($1,'nfl',now()-interval '6 days',false,15,'BAL','CIN')",[otherPast]);
await db.query(`update private.nfl_today_matchup_evidence_v1 set comparable_game_ids=array[$1::uuid],
 comparable_dates=array[(select kickoff from games where id=$1)] where leg_key=$2`,[otherPast,key(1)]);
assert.equal((await invoke([key(1)]))[0].verifiedMatchup,null);
// Even if the test reviewer copies the mutated typed row, historical packet correspondence fails.
await db.query(`update private.nfl_today_reviewed_packets_v1 a set reviewed_row=to_jsonb(x) from private.nfl_today_matchup_evidence_v1 x where a.leg_key=x.leg_key`);
assert.equal((await invoke([key(1)]))[0].verifiedMatchup,null);
// Forge both the packet and typed arrays to a real same-week game with wrong
// athlete and team. Even a matching test admission cannot bypass canonical binding.
await db.query(`update private.nfl_today_matchup_evidence_v1 x set packet=jsonb_set(packet,'{comparables,0}',
 jsonb_build_object('gameId',x.comparable_game_ids[1],'date',x.comparable_dates[1],'week',15,
 'playerId','00-0040715','team','DET','opponent','NYG','final',true,'value',10,'opportunities',4))`);
await db.query(`update private.nfl_today_reviewed_packets_v1 a set reviewed_row=to_jsonb(x) from private.nfl_today_matchup_evidence_v1 x where a.leg_key=x.leg_key`);
assert.equal((await invoke([key(1)]))[0].verifiedMatchup,null);
await db.query("update private.nfl_today_matchup_evidence_v1 set expires_at=now()-interval '1 second'");
assert.equal((await invoke([key(1)]))[0].verifiedMatchup,null);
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

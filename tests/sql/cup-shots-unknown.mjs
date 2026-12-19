// Stored reports whose shots on target add up to fewer than a club's goals: that club's shots
// become unknown (null); every other value, and every other club, is left as it was.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
await db.exec(`create schema private;
create table private.competition_appearances(league text,event text,players jsonb,primary key(league,event));`);
const p = (id, club, goals, shots) => ({
  id,
  club,
  goals,
  assists: 0,
  shots,
  start: true,
});
const rows = {
  // Zeros for both clubs, three goals: both clubs unknown.
  900001: [p("1", "10", 2, 0), p("2", "10", 0, 0), p("3", "20", 1, 0)],
  // One club with real data, the other with zeros and a goal.
  900002: [p("4", "10", 1, 3), p("5", "20", 1, 0), p("6", "20", 0, 0)],
  // Goalless with no shots on target: possible, kept.
  900003: [p("7", "10", 0, 0), p("8", "20", 0, 0)],
};
for (const [event, players] of Object.entries(rows))
  await db.query(
    "insert into private.competition_appearances values ('eng.fa',$1,$2)",
    [event, JSON.stringify(players)],
  );
await db.query(
  "insert into private.competition_appearances values ('eng.fa','900004',null)",
);
await db.exec(
  readFileSync(
    "supabase/migrations/20261219233000_cup_shots_unknown.sql",
    "utf8",
  ),
);
const shots = async (event) =>
  (
    await db.query(
      "select coalesce(jsonb_agg(p->'shots' order by ord),'[]') s from private.competition_appearances, jsonb_array_elements(players) with ordinality e(p,ord) where event=$1",
      [event],
    )
  ).rows[0].s;
assert.deepEqual(await shots("900001"), [null, null, null]);
assert.deepEqual(await shots("900002"), [3, null, null]);
assert.deepEqual(await shots("900003"), [0, 0]);
const kept = (
  await db.query(
    "select players from private.competition_appearances where event='900002'",
  )
).rows[0].players;
assert.deepEqual(
  kept[1],
  { ...rows["900002"][1], shots: null },
  "only shots change",
);
console.log("cup shots unknown: ok");

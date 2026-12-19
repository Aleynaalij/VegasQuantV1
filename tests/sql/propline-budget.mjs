// PropLine daily budget: requests counted per UTC day; the allowance is learned from the count at
// the first refusal of a day that was counted from its start; service role only.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
await db.exec(
  "create role anon;create role authenticated;create role service_role;create schema private;",
);
await db.exec(
  readFileSync(
    "supabase/migrations/20261219230000_propline_budget.sql",
    "utf8",
  ),
);
const spend = async (n, refused = false, quota = null) =>
  (
    await db.query("select public.propline_spend($1,$2,$3::jsonb) r", [
      n,
      refused,
      quota && JSON.stringify(quota),
    ])
  ).rows[0].r;

// The first day is not counted from its start: its refusal teaches nothing.
let b = await spend(3);
assert.equal(b.requests, 3);
assert.equal(b.learned_limit, null);
b = await spend(1, true);
assert.equal(b.requests, 4);
assert.equal(b.learned_limit, null, "deploy day: counting began mid-day");

// Yesterday was counted, so today's first refusal sets the allowance: the count before it.
await db.exec(
  "update private.propline_usage set day=day-1;insert into private.propline_usage(day,requests) values ((now() at time zone 'utc')::date - 2, 10)",
);
await spend(1, false, { "x-requests-remaining": 3 });
await db.exec(
  "update private.propline_usage set requests=997 where day=(now() at time zone 'utc')::date",
);
b = await spend(1, true);
assert.equal(b.requests, 998);
assert.equal(b.learned_limit, 997);
b = await spend(1, true);
assert.equal(b.learned_limit, 997, "only the first refusal counts");
const row = (
  await db.query(
    "select quota from private.propline_usage where day=(now() at time zone 'utc')::date",
  )
).rows[0];
assert.deepEqual(
  row.quota,
  { "x-requests-remaining": 3 },
  "numbers kept for the admin view",
);

// Weeks of successful pacing bring no new refusals: the learned allowance is kept.
await db.exec("update private.propline_usage set day=day-40");
b = await spend(1);
assert.equal(b.requests, 1);
assert.equal(
  b.learned_limit,
  997,
  "kept until a newer fully counted day replaces it",
);

for (const bad of [-1, 51, null])
  await assert.rejects(spend(bad), "bounded counts");
await assert.rejects(
  db.query("select public.propline_spend(1,false,'[1]'::jsonb)"),
  "quota must be an object",
);

await db.exec("set role authenticated");
await assert.rejects(spend(1));
await assert.rejects(db.query("select public.propline_budget()"));
await assert.rejects(db.query("select * from private.propline_usage"));
await db.exec("reset role");
console.log("propline budget: ok");

import assert from "node:assert/strict";
import test from "node:test";
import {
  COMPETITION_CAP,
  competitionLinesDue,
  linesCache,
} from "../supabase/functions/competition-sync/cadence";

const H = 3600000;
const now = Date.parse("2026-12-19T12:00:00Z");

test("a league with nothing scheduled this week never spends on lines", () => {
  assert.equal(competitionLinesDue([], null, now), false);
  assert.equal(competitionLinesDue([now + 8 * 24 * H], null, now), false);
  assert.equal(competitionLinesDue([now - H], null, now), false);
});

test("lines refresh faster as the next kickoff nears", () => {
  const day = [now + 30 * H];
  assert.equal(competitionLinesDue(day, null, now), true);
  assert.equal(competitionLinesDue(day, now - 7 * H, now), false);
  assert.equal(competitionLinesDue(day, now - 8 * H, now), true);
  const today = [now + 10 * H];
  assert.equal(competitionLinesDue(today, now - 1.5 * H, now), false);
  assert.equal(competitionLinesDue(today, now - 2 * H, now), true);
  const soon = [now + H, now + 30 * H];
  assert.equal(competitionLinesDue(soon, now - 20 * 60000, now), false);
  assert.equal(competitionLinesDue(soon, now - 30 * 60000, now), true);
});

test("the per-league cache keeps known leagues and past times only", () => {
  assert.deepEqual(
    linesCache(
      {
        "esp.1": new Date(now - H).toISOString(),
        "xxx.9": new Date(now - H).toISOString(),
        "ita.1": new Date(now + H).toISOString(),
        "ger.1": 5,
      },
      ["esp.1", "ita.1", "ger.1"],
      now,
    ),
    { "esp.1": new Date(now - H).toISOString() },
  );
  assert.deepEqual(linesCache(null, ["esp.1"], now), {});
  assert.deepEqual(linesCache([], ["esp.1"], now), {});
});

test("the code cap matches the database reserve cap", async () => {
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(
    "supabase/migrations/20261219140000_competition_pricing_budget.sql",
    "utf8",
  );
  assert.match(
    sql,
    new RegExp(`p_sport='competitions' then ${COMPETITION_CAP} `),
  );
});

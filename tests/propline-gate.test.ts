import test from "node:test";
import assert from "node:assert/strict";
import {
  FIRST_PAUSE,
  MAX_PAUSE,
  PropLineLimited,
  nextPause,
  pausedUntil,
  propLineGate,
  readPauseDetails,
  recordRecovery,
  recordRefusal,
  retryAfterMs,
} from "../supabase/functions/live-sync/propline-gate.ts";
import { readPropLine as readLive } from "../supabase/functions/live-sync/propline-live.ts";
import { readPropLine as readFight } from "../supabase/functions/fight-sync/propline-fights.ts";

const now = Date.parse("2026-12-19T20:00:00Z");

test("Retry-After is read as seconds or a date, clamped, and ignored when unusable", () => {
  assert.equal(retryAfterMs("120", now), 120000);
  assert.equal(retryAfterMs("5", now), 60000);
  assert.equal(retryAfterMs("999999", now), 6 * 3600000);
  assert.equal(retryAfterMs(new Date(now + 600000).toUTCString(), now), 600000);
  for (const v of [null, "", "soon", "-3", new Date(now - 1000).toUTCString()])
    assert.equal(retryAfterMs(v, now), null, String(v));
});

test("pauses start at five minutes, double while refusals continue, and cap at an hour", () => {
  const first = nextPause(null, null, now);
  assert.deepEqual(first, { until: now + FIRST_PAUSE, pause: FIRST_PAUSE });
  // Refused again right after the pause ends: the streak doubles.
  let p = first;
  const seen: number[] = [];
  for (let i = 0; i < 6; i++) {
    p = nextPause(p, null, p.until + 1000);
    seen.push(p.pause / 60000);
  }
  assert.deepEqual(seen, [10, 20, 40, 60, 60, 60]);
  assert.equal(p.pause, MAX_PAUSE);
  // A refusal long after the last pause starts over.
  assert.equal(nextPause(p, null, p.until + MAX_PAUSE + 1).pause, FIRST_PAUSE);
  // The provider's own wait wins when longer.
  assert.equal(nextPause(null, 30 * 60000, now).pause, 30 * 60000);
  assert.equal(nextPause(null, 60000, now).pause, FIRST_PAUSE);
});

test("only a well-formed stored pause is read", () => {
  assert.deepEqual(
    readPauseDetails({ until: "2026-12-19T20:05:00Z", pause_ms: 300000 }),
    { until: Date.parse("2026-12-19T20:05:00Z"), pause: 300000 },
  );
  for (const d of [null, {}, { until: "x", pause_ms: 1 }, { until: "2026-12-19T20:05:00Z", pause_ms: 0 }])
    assert.equal(readPauseDetails(d), null);
});

test("both PropLine readers turn a 429 into a pause signal and keep other errors as they were", async () => {
  const reply = (status: number, headers: Record<string, string> = {}) =>
    (async () => new Response("secret body", { status, headers })) as unknown as typeof fetch;
  for (const read of [readLive, readFight]) {
    const limited = await read("x", "key", reply(429, { "retry-after": "90" })).catch((e) => e);
    assert.ok(limited instanceof PropLineLimited);
    assert.equal(limited.message, "PropLine request failed (HTTP 429)");
    assert.equal(limited.retryAfter, 90000);
    assert.doesNotMatch(JSON.stringify({ ...limited, m: limited.message }), /secret|key/);
    const bare = (await read("x", "key", reply(429)).catch((e) => e)) as PropLineLimited;
    assert.equal(bare.retryAfter, null);
    const other = (await read("x", "key", reply(503)).catch((e) => e)) as Error;
    assert.ok(!(other instanceof PropLineLimited));
    assert.equal(other.message, "PropLine request failed (HTTP 503)");
  }
});

test("a refusal is recorded in feed_runs and pauses every caller until it ends", async () => {
  const runs: { provider: string; status: string; details: unknown }[] = [];
  const db = {
    from: (table: string) => {
      assert.equal(table, "feed_runs");
      const q = {
        select: () => q,
        eq: () => q,
        in: (_: string, statuses: string[]) => {
          assert.deepEqual(statuses, ["rate_limited", "recovered"]);
          return q;
        },
        order: () => q,
        limit: async () => ({
          data: runs.filter((r) => r.provider === "PropLine" && r.status !== "other").slice(-1),
          error: null,
        }),
        insert: async (row: (typeof runs)[number]) => {
          runs.push(row);
          return { error: null };
        },
      };
      return q;
    },
  };
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await pausedUntil(db, now), null);
    const first = await recordRefusal(db, "live-sync", null, now);
    assert.equal(first.pause, FIRST_PAUSE);
    assert.equal(await pausedUntil(db, now + 60000), first.until);
    assert.equal(await pausedUntil(db, first.until + 1), null);
    const second = await recordRefusal(db, "boxing-sync", null, first.until + 1000);
    assert.equal(second.pause, 2 * FIRST_PAUSE);
    assert.deepEqual(
      Object.keys(runs[1].details as object).sort(),
      ["caller", "http", "pause_ms", "retry_after_ms", "until"],
    );
    // A success after the pause ends the streak: the next refusal pauses five minutes again.
    assert.deepEqual(await propLineGate(db, second.until + 1), { until: null, pending: true });
    await recordRecovery(db, "live-sync");
    assert.deepEqual(await propLineGate(db, second.until + 2), { until: null, pending: false });
    const fresh = await recordRefusal(db, "live-sync", null, second.until + 60000);
    assert.equal(fresh.pause, FIRST_PAUSE);
  } finally {
    console.warn = warn;
  }
});

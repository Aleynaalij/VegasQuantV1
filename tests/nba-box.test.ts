import test from "node:test";
import assert from "node:assert/strict";
import {
  boxTeams,
  FAILURE_COOLDOWN_MS,
  loadNbaBox,
  ORIGIN_DEADLINE_MS,
  parseNbaBox,
  readNbaBox,
  resetNbaBoxMemo,
  SHARED_WAIT_MS,
  validBoxTeam,
} from "../src/lib/nba-box";
import { GET } from "../src/app/api/nba/box/route";
import type { SupabaseClient } from "@supabase/supabase-js";

const ROW = { game_id: "g1", athlete_id: 7, player: "Sample Guard", team: "Sample City", played: true, minutes: 30, points: 20, rebounds: 4, assists: 6, threes: 3, position: "G" };

// A fake PostgREST client: records each table read and answers from synthetic rows.
function fakeClient(reads: string[]) {
  const rows: Record<string, unknown[]> = {
    nba_player_results: [
      { game_id: "g1", athlete_id: 7, player: "Sample Guard", team: "Sample City", played: true, minutes: 30, points: 20, rebounds: 4, assists: 6, threes: 3, position: "G" },
    ],
    nba_player_three_attempts: [{ game_id: "g1", athlete_id: 7, attempts: 8 }],
  };
  const query = (table: string) => {
    let signal: AbortSignal | undefined;
    const q = {
      select: () => q, in: () => q, eq: () => q, order: () => q,
      abortSignal: (s: AbortSignal) => ((signal = s), q),
      range: () => ({
        then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) =>
          (signal?.aborted
            ? Promise.reject(new Error("aborted"))
            : Promise.resolve({ data: rows[table], error: null })
          ).then(ok, bad),
        abortSignal: (s: AbortSignal) => ((signal = s), q.range()),
      }),
    };
    return q;
  };
  return { from: (t: string) => (reads.push(t), query(t)) } as unknown as SupabaseClient;
}

test("the direct reader returns box rows and attempts for tonight's teams", async () => {
  const reads: string[] = [];
  const r = await readNbaBox(fakeClient(reads), ["Sample City"]);
  assert.equal(r.box.length, 1);
  assert.deepEqual(r.attempts, [["g1", "7", 8]]);
  assert.deepEqual(reads.sort(), ["nba_player_results", "nba_player_results", "nba_player_three_attempts"]);
});

test("in the browser, visitors share the edge-cached copy and fall back if it fails", async () => {
  const g = globalThis as unknown as { window?: unknown; fetch: typeof fetch };
  const realFetch = g.fetch;
  g.window = {};
  resetNbaBoxMemo();
  try {
    const asked: string[] = [];
    g.fetch = (async (url: string) => {
      asked.push(url);
      return new Response(JSON.stringify({ box: [ROW], attempts: [["g1", "7", 8]] }), { status: 200 });
    }) as typeof fetch;
    const reads: string[] = [];
    const shared = await loadNbaBox(fakeClient(reads), ["Zeta Club", "Alpha Club"], true);
    assert.deepEqual(asked, ["/api/nba/box?team=Alpha+Club&team=Zeta+Club"], "sorted: one cache key per slate");
    assert.equal(shared.box.length, 1);
    assert.equal(reads.length, 0, "no direct database read when the shared copy answers");

    g.fetch = (async () => new Response("{}", { status: 503 })) as typeof fetch;
    const fallback = await loadNbaBox(fakeClient(reads), ["Alpha Club"], true);
    assert.equal(fallback.attempts.length, 1);
    assert.ok(reads.length > 0, "a failed shared read falls back to the direct read");

    const custom: string[] = [];
    await loadNbaBox(fakeClient(custom), ["Alpha Club"], false);
    assert.ok(custom.length > 0, "a caller with its own client keeps reading directly");
  } finally {
    delete g.window;
    g.fetch = realFetch;
  }
});

test("the route rejects bad team lists before any read", async () => {
  assert.equal(validBoxTeam("Boston Celtics"), true);
  assert.equal(validBoxTeam("x;drop"), false);
  assert.deepEqual(boxTeams(["b", "a", "b"]), ["a", "b"]);
  assert.equal((await GET(new Request("http://x/api/nba/box"))).status, 400);
  assert.equal((await GET(new Request("http://x/api/nba/box?team=a%3Bdrop"))).status, 400);
  const many = Array.from({ length: 31 }, (_, i) => `team=Club ${i}`).join("&");
  assert.equal((await GET(new Request(`http://x/api/nba/box?${many}`))).status, 400);
});

test("the route uses the site's built-in public defaults, not env vars production never sets", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../src/app/api/nba/box/route.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /process\.env\.NEXT_PUBLIC_SUPABASE/);
  assert.match(src, /import \{ publishableKey, supabaseUrl \} from "@\/lib\/supabase"/);
  // A good request reaches the read (no early 503 for missing env): with env unset, a stubbed fetch is called.
  const saved = { u: process.env.NEXT_PUBLIC_SUPABASE_URL, k: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY };
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const realFetch = globalThis.fetch;
  const hosts: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    hosts.push(new URL(String(input instanceof Request ? input.url : input)).host);
    return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  try {
    const res = await GET(new Request("http://x/api/nba/box?team=Sample%20City"));
    assert.equal(res.status, 200);
    assert.match(res.headers.get("cache-control") ?? "", /s-maxage=300/);
    assert.ok(hosts.length > 0 && hosts.every((h) => h.endsWith(".supabase.co")));
  } finally {
    globalThis.fetch = realFetch;
    if (saved.u !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = saved.u;
    if (saved.k !== undefined) process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = saved.k;
  }
});

// Browser helpers for the tests below.
function inBrowser(respond: (url: string) => Promise<Response> | Response) {
  const g = globalThis as unknown as { window?: unknown; fetch: typeof fetch };
  const realFetch = g.fetch;
  const asked: string[] = [];
  g.window = {};
  g.fetch = (async (url: string) => (asked.push(String(url)), respond(String(url)))) as typeof fetch;
  resetNbaBoxMemo();
  return {
    asked,
    done() {
      delete g.window;
      g.fetch = realFetch;
      resetNbaBoxMemo();
    },
  };
}

test("a malformed shared payload is never used; the page reads directly instead", async () => {
  for (const bad of [
    { box: [{ game_id: "c" }], attempts: [] },
    { box: [{ ...ROW, points: "20" }], attempts: [] },
    { box: [ROW], attempts: [["g1", "7"]] },
    { box: [ROW] },
    "not json object",
    null,
  ])
    assert.equal(parseNbaBox(bad), null, JSON.stringify(bad));
  assert.deepEqual(parseNbaBox({ box: [ROW], attempts: [["g1", "7", 8]] }), {
    box: [ROW],
    attempts: [["g1", "7", 8]],
  });
  const b = inBrowser(() => new Response(JSON.stringify({ box: [{ game_id: "c" }], attempts: [] })));
  try {
    const reads: string[] = [];
    const r = await loadNbaBox(fakeClient(reads), ["Sample City"], true);
    assert.equal(r.box[0].player, "Sample Guard", "real rows from the direct read");
    assert.ok(reads.length > 0);
  } finally {
    b.done();
  }
});

test("components in one tab share one read of the slate (a cold key is fetched once)", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const b = inBrowser(async () => {
    await gate;
    return new Response(JSON.stringify({ box: [ROW], attempts: [] }));
  });
  try {
    const reads: string[] = [];
    const calls = [1, 2, 3, 4].map(() => loadNbaBox(fakeClient(reads), ["Sample City"], true));
    release();
    const all = await Promise.all(calls);
    assert.equal(b.asked.length, 1, "one fetch for four concurrent callers");
    assert.ok(all.every((r) => r.box.length === 1));
    await loadNbaBox(fakeClient(reads), ["Sample City"], true);
    assert.equal(b.asked.length, 1, "reused within five minutes");
    assert.equal(reads.length, 0);
  } finally {
    b.done();
  }
});

test("when the shared copy fails, a tab makes one direct read per slate, not one per caller", async () => {
  const b = inBrowser(() => new Response("{}", { status: 503 }));
  try {
    const reads: string[] = [];
    await Promise.all([1, 2, 3].map(() => loadNbaBox(fakeClient(reads), ["Sample City"], true)));
    await loadNbaBox(fakeClient(reads), ["Sample City"], true);
    assert.equal(b.asked.length, 1);
    assert.equal(reads.length, 3, "one direct read (its three table queries) for four callers");
  } finally {
    b.done();
  }
});

const failingClient = (reads: string[]) =>
  ({
    from: (table: string) => {
      const q = {
        select: () => q, in: () => q, eq: () => q, order: () => q,
        range: async () => (reads.push(table), { data: null, error: new Error("db down") }),
      };
      return q;
    },
  }) as unknown as SupabaseClient;

function withClock() {
  const real = Date.now;
  let now = real();
  Date.now = () => now;
  return { advance: (ms: number) => (now += ms), restore: () => (Date.now = real) };
}

test("a failed read cools down: callers within a minute reuse the failure, then one retry", async () => {
  const clock = withClock();
  const b = inBrowser(() => new Response("{}", { status: 503 }));
  try {
    const bad: string[] = [];
    await assert.rejects(loadNbaBox(failingClient(bad), ["Sample City"], true));
    assert.equal(b.asked.length, 1);
    assert.equal(bad.length, 1, "one direct read attempt");
    // Staggered callers during the cooldown: no new shared fetch, no new database read.
    for (const step of [1000, 20000, 30000]) {
      clock.advance(step);
      await assert.rejects(loadNbaBox(failingClient(bad), ["Sample City"], true));
    }
    assert.equal(b.asked.length, 1);
    assert.equal(bad.length, 1);
    clock.advance(FAILURE_COOLDOWN_MS);
    const reads: string[] = [];
    const r = await loadNbaBox(fakeClient(reads), ["Sample City"], true);
    assert.equal(r.box.length, 1, "after the cooldown, one retry succeeds");
    assert.equal(b.asked.length, 2);
  } finally {
    b.done();
    clock.restore();
  }
});

test("the origin gives up before the browser does, so the two reads never overlap", () => {
  assert.ok(ORIGIN_DEADLINE_MS < SHARED_WAIT_MS, `${ORIGIN_DEADLINE_MS} < ${SHARED_WAIT_MS}`);
});

test("an origin read stops when its deadline passes", async () => {
  const reads: string[] = [];
  const signal = AbortSignal.abort();
  await assert.rejects(readNbaBox(fakeClient(reads), ["Sample City"], signal), /aborted/);
});

test("concurrent cache misses on one server instance share a single database read", async () => {
  const realFetch = globalThis.fetch;
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    await gate;
    return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  try {
    const url = "http://x/api/nba/box?team=Sample%20City";
    const pending = [1, 2, 3].map(() => GET(new Request(url)));
    await new Promise((r) => setTimeout(r, 20));
    release();
    const res = await Promise.all(pending);
    assert.ok(res.every((r) => r.status === 200));
    assert.equal(calls, 1, "three requests, one roster query (no players, so no per-player reads)");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a failed origin read is never cached as data", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("boom", { status: 500 })) as typeof fetch;
  try {
    const res = await GET(new Request("http://x/api/nba/box?team=Sample%20City"));
    assert.equal(res.status, 503);
    assert.equal(res.headers.get("cache-control"), "no-store");
  } finally {
    globalThis.fetch = realFetch;
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { boxTeams, loadNbaBox, readNbaBox, validBoxTeam } from "../src/lib/nba-box";
import { GET } from "../src/app/api/nba/box/route";
import type { SupabaseClient } from "@supabase/supabase-js";

// A fake PostgREST client: records each table read and answers from synthetic rows.
function fakeClient(reads: string[]) {
  const rows: Record<string, unknown[]> = {
    nba_player_results: [
      { game_id: "g1", athlete_id: 7, player: "Sample Guard", team: "Sample City", played: true, minutes: 30, points: 20, rebounds: 4, assists: 6, threes: 3, position: "G" },
    ],
    nba_player_three_attempts: [{ game_id: "g1", athlete_id: 7, attempts: 8 }],
  };
  const query = (table: string) => {
    const q = {
      select: () => q, in: () => q, eq: () => q, order: () => q,
      range: async () => ({ data: rows[table], error: null }),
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
  try {
    const asked: string[] = [];
    g.fetch = (async (url: string) => {
      asked.push(url);
      return new Response(JSON.stringify({ box: [{ game_id: "c" }], attempts: [] }), { status: 200 });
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

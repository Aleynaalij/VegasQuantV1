import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { loadLastOpponent, lastOpponentResult } from "../src/lib/nba-last-opponent";

const match = (tipoff: string, points: number, rebounds: number) => ({
  tipoff,
  result: {
    source_url: "https://www.espn.com/nba/boxscore/_/gameId/123",
    player: [{ points, rebounds, minutes: 34 }],
  },
});

test("reads the latest verified appearance across either venue and prior seasons", async () => {
  const older = match("2025-03-01T01:00:00Z", 22, 7);
  const latest = match("2026-02-02T00:00:00Z", 28, 9);
  const requests: URL[] = [];
  const client = createClient("https://example.supabase.co", "test", {
    auth: { persistSession: false },
    global: { fetch: async (input) => {
      const url = new URL(String(input));
      requests.push(url);
      return Response.json([url.searchParams.has("away_team") ? older : latest]);
    } },
  });
  const result = await loadLastOpponent(client, "42", "New York Knicks", "2026-11-28T22:00:00Z", "player_points", 15.5, new AbortController().signal);
  assert.equal(requests.length, 2);
  for (const { searchParams: q } of requests) {
    const home = q.has("away_team");
    assert.equal(q.get(home ? "away_team" : "home_team"), "eq.New York Knicks");
    assert.equal(q.get("result.player.side"), home ? "eq.home" : "eq.away");
    assert.equal(q.get("result.player.athlete_id"), "eq.42");
    assert.equal(q.get("result.player.played"), "eq.true");
    assert.equal(q.get("progress.status"), "eq.FINAL");
    assert.equal(q.get("limit"), "1");
    assert.match(q.get("tipoff")!, /^lt\./);
    assert.equal(q.has("season"), false);
  }
  assert.deepEqual(result, {
    at: latest.tipoff, value: 28, minutes: 34,
    source: latest.result.source_url, comparison: "above",
  });
});

test("uses the selected stat, distinguishes equality, and handles no history", () => {
  const matches = [match("2026-02-02T00:00:00Z", 28, 9)];
  assert.equal(lastOpponentResult(matches, "player_rebounds", 9)?.comparison, "matched");
  assert.equal(lastOpponentResult(matches, "player_rebounds", 9.5)?.comparison, "below");
  assert.equal(lastOpponentResult([], "player_points", 15.5), null);
});

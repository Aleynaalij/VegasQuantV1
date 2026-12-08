import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { loadCourt } from "../src/lib/nba-tonight";

// Records the REST requests loadCourt makes; every table answers with no rows.
test("loadCourt keeps shots, on/off and pace to the selected season", async () => {
  const urls: string[] = [];
  const client = createClient("https://example.supabase.co", "anon", {
    global: {
      fetch: async (input: RequestInfo | URL) => {
        urls.push(decodeURIComponent(String(input)));
        return new Response("[]", {
          headers: { "content-type": "application/json" },
        });
      },
    },
  });
  await loadCourt("1234", 2027, client as never);
  const of = (table: string) => urls.find((u) => u.includes(`/${table}?`))!;
  assert.match(
    of("nba_shots"),
    /nba_player_results\.nba_game_results\.nba_games\.season=eq\.2027/,
  );
  assert.match(
    of("nba_player_onoff"),
    /nba_player_results\.nba_game_results\.nba_games\.season=eq\.2027/,
  );
  assert.match(
    of("nba_team_box"),
    /nba_game_results\.nba_games\.season=eq\.2027/,
  );
  urls.length = 0;
  await loadCourt("1234", null, client as never);
  assert.ok(!of("nba_shots").includes("season=eq"));
});

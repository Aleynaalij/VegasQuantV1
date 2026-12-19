import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { loadSlate } from "../src/lib/nba-tonight";

const NOW = Date.parse("2026-12-19T00:00:00Z");
const game = {
  id: "00000000-0000-4000-8000-000000000001",
  away_team: "Synthetic Comets",
  home_team: "Example Owls",
  away_abbreviation: "SYC",
  home_abbreviation: "EXO",
  tipoff: "2026-12-19T01:00:00Z",
  tipoff_tbd: false,
  season: 2027,
};

/** A real supabase-js client over a stub that records every request and answers with empty pages. */
function client(seen: string[]) {
  return createClient(
    "https://example.supabase.co",
    "sb_publishable_synthetic",
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: async (input: RequestInfo | URL) => {
          const url = new URL(
            String(input instanceof Request ? input.url : input),
          );
          seen.push(decodeURIComponent(url.pathname + url.search));
          const upcoming =
            url.pathname.endsWith("/nba_games") &&
            url.searchParams.getAll("tipoff").some((v) => v.startsWith("lte."));
          return Response.json(upcoming ? [game] : []);
        },
      },
    },
  );
}

test("Home's slate starts its public reads before the membership answer arrives", async () => {
  const seen: string[] = [];
  let answer!: (member: boolean) => void;
  const membership = new Promise<boolean>((r) => (answer = r));
  const slate = loadSlate(
    membership,
    undefined,
    client(seen),
    false,
    undefined,
    true,
  );
  // Let the public reads run while membership is still pending.
  for (
    let i = 0;
    i < 50 && !seen.some((u) => u.includes("nba_player_three_attempts"));
    i++
  )
    await new Promise((r) => setTimeout(r, 5));
  assert(seen.some((u) => u.includes("/nba_result_progress")));
  assert(
    !seen.some((u) => u.includes("nba_observations") || u.includes("rpc/")),
  );
  answer(true);
  const s = await slate;
  assert.equal(s.games.length, 1);
  assert(seen.some((u) => u.includes("rpc/nba_player_usage")));
  assert(
    seen.some(
      (u) => u.includes("nba_observations") && u.includes("kind=eq.injury"),
    ),
  );
});

test("Home's prop read keeps FanDuel history and only other books' last hour", async () => {
  const seen: string[] = [];
  await loadSlate(
    Promise.resolve(true),
    undefined,
    client(seen),
    false,
    NOW,
    true,
  );
  const props = seen.filter(
    (u) => u.includes("nba_observations") && u.includes("kind=eq.prop"),
  );
  assert.equal(props.length, 1);
  assert.match(
    props[0],
    /or=\(payload->>book\.eq\.FanDuel,observed_at\.gte\.\d{4}-\d\d-\d\dT[\d:.]+Z\)/,
  );
  const injury = seen.find((u) => u.includes("kind=eq.injury"))!;
  assert(!injury.includes("or="));
});

test("other slate callers still read every book's full prop history", async () => {
  const seen: string[] = [];
  await loadSlate(true, undefined, client(seen), false, NOW);
  const props = seen.filter((u) => u.includes("kind=eq.prop"));
  assert.equal(props.length, 1);
  assert(!props[0].includes("or="));
});

test("a pending non-member answer skips every member-only read", async () => {
  const seen: string[] = [];
  const s = await loadSlate(
    Promise.resolve(false),
    undefined,
    client(seen),
    false,
    NOW,
    true,
  );
  assert.equal(s.games.length, 1);
  assert(
    !seen.some((u) => u.includes("nba_observations") || u.includes("rpc/")),
  );
});

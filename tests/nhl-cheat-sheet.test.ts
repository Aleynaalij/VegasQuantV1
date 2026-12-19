import test from "node:test";
import assert from "node:assert/strict";
import type { SportPage } from "../src/lib/sport-contract";
import { nhlSheetLines, loadNhlCheatSheet } from "../src/lib/nhl-cheat-sheet-loader";
import { buildCheatSheetExportSvg } from "../src/lib/cheat-sheet-export";

// Fri Dec 18, 10:00 p.m. Eastern.
const asOf = Date.parse("2026-12-19T03:00:00Z");
const source = {
  url: "https://example.invalid/odds",
  sha256: "0".repeat(64),
  retrieved_at: "2026-12-19T02:55:00Z",
};
const team = (abbr: string) => ({
  id: abbr,
  provider_id: abbr,
  name: `${abbr} Fixtures`,
  short_name: abbr,
  abbreviation: abbr,
});
const game = (id: string, start: string, away: string, home: string) => ({
  id,
  sport: "nhl",
  provider_id: id,
  slug: `${away.toLowerCase()}-${home.toLowerCase()}-${id}`,
  away: team(away),
  home: team(home),
  start_time: start,
  start_time_tbd: false,
  season: 2027,
  season_type: 2,
  venue: null,
  neutral_site: null,
  status: "STATUS_SCHEDULED",
  completed: false,
  away_score: null,
  home_score: null,
});
const market = (
  gameId: string,
  player: string,
  raw: "player_shots_on_goal" | "player_goals",
  line: number,
) =>
  (["Over", "Under"] as const).map((direction) => ({
    id: `${gameId}-${player}-${raw}-${direction}`,
    game_id: gameId,
    sport: "nhl",
    book: "FanDuel",
    market: raw,
    period: "full_game",
    selection: `${player} ${direction}`,
    player,
    athlete_id: null,
    side: null,
    direction,
    line,
    odds: direction === "Over" ? -120 : 100,
    observed_at: "2026-12-19T02:55:00Z",
    expires_at: "2026-12-19T06:00:00Z",
    settlement: "skater_stats_excluding_shootout",
    settlement_note: "Fixture",
    source,
  }));
const page = {
  version: 1,
  sport: "nhl",
  access: true,
  generated_at: "2026-12-19T03:00:00Z",
  facts: [],
  selections: [],
  results: [],
  games: [
    // Already started: never on the sheet.
    game("started", "2026-12-19T00:00:00Z", "AAA", "BBB"),
    // 10:30 p.m. Eastern tonight: the slate stays on Dec 18.
    game("late", "2026-12-19T03:30:00Z", "CCC", "DDD"),
    game("later", "2026-12-19T04:00:00Z", "EEE", "FFF"),
    // Tomorrow's game is not on tonight's slate.
    game("tomorrow", "2026-12-20T00:00:00Z", "GGG", "HHH"),
  ],
  markets: [
    ...market("started", "Rowan Fixture", "player_shots_on_goal", 2.5),
    ...market("late", "Rowan Fixture", "player_shots_on_goal", 2.5),
    ...market("late", "Rowan Fixture", "player_goals", 0.5),
    ...market("late", "Morgan Test", "player_shots_on_goal", 1.5),
    ...market("late", "Jordan Placeholder", "player_shots_on_goal", 1.5),
    ...market("later", "Jordan Placeholder", "player_shots_on_goal", 1.5),
    ...market("later", "Casey Example", "player_shots_on_goal", 3.5),
    ...market("tomorrow", "Ellis Sample", "player_shots_on_goal", 2.5),
  ],
} as unknown as SportPage;
const skaters = [
  { game_id: "late", athlete_id: "1", player: "Rowan Fixture" },
  // Two skaters with the same name in one game: neither can be tied to the price.
  { game_id: "late", athlete_id: "2", player: "Morgan Test" },
  { game_id: "late", athlete_id: "3", player: "Morgan Test" },
  // Listed in two games tonight: left out.
  { game_id: "late", athlete_id: "4", player: "Jordan Placeholder" },
  { game_id: "later", athlete_id: "4", player: "Jordan Placeholder" },
  // Traded: played for teams in both games, listed only in "later". Counts there.
  { game_id: "late", athlete_id: "5", player: "Casey Example" },
  { game_id: "later", athlete_id: "5", player: "Casey Example" },
  // Departed: played for a team in "late", no listing tonight, so no rows.
  { game_id: "late", athlete_id: "6", player: "Ellis Sample" },
];

test("NHL sheet keeps tonight's unstarted games and verified skaters only", () => {
  const { slate, lines, unverified } = nhlSheetLines(page, skaters, asOf);
  assert.equal(slate, "2026-12-18");
  assert.deepEqual(
    lines.map((l) => [l.gameId, l.athleteId, l.market, l.line]),
    [
      ["late", "1", "goals", 0.5],
      ["late", "1", "shots", 2.5],
      ["later", "5", "shots", 3.5],
    ].sort(),
  );
  // Morgan Test (ambiguous name) and Jordan Placeholder (listed in two games).
  assert.equal(unverified, 2);
  assert.equal(lines[0].matchup, "CCC @ DDD");
  // After the last puck drop, the sheet rolls to tomorrow.
  const next = nhlSheetLines(page, skaters, Date.parse("2026-12-19T04:05:00Z"));
  assert.equal(next.slate, "2026-12-19");
});

function fakeDb(opts: { allowed?: boolean } = {}) {
  const box = [
    // Athlete 1's games, including one for a former team (no team filter is applied).
    { game_id: "g1", athlete_id: "1", shots: 3, goals: 1, sports_games: { start_time: "2026-12-16T00:00:00Z" } },
    { game_id: "g2", athlete_id: "1", shots: 2, goals: 0, sports_games: { start_time: "2026-12-14T00:00:00Z" } },
    { game_id: "g3", athlete_id: "1", shots: 5, goals: 0, sports_games: { start_time: "2026-12-12T00:00:00Z" } },
    // Not a recorded final: ignored.
    { game_id: "g4", athlete_id: "1", shots: 9, goals: 3, sports_games: { start_time: "2026-12-17T00:00:00Z" } },
    // Someone else's game never counts for athlete 1.
    { game_id: "g1", athlete_id: "9", shots: 9, goals: 3, sports_games: { start_time: "2026-12-16T00:00:00Z" } },
    { game_id: "g5", athlete_id: "5", shots: 4, goals: 0, sports_games: { start_time: "2026-12-15T00:00:00Z" } },
  ];
  const builder = (table: string) => {
    const filters: [string, unknown][] = [];
    const chain = {
      select: () => chain,
      order: () => chain,
      eq: (k: string, v: unknown) => (filters.push([k, [v]]), chain),
      in: (k: string, v: unknown[]) => (filters.push([k, v]), chain),
      range: (from: number) => Promise.resolve(run(from)),
      then: (resolve: (v: unknown) => void) => resolve(run(0)),
    };
    const run = (from: number) => {
      if (from > 0) return { data: [], error: null };
      if (table === "nhl_skater_games") {
        const ids = filters.find(([k]) => k === "athlete_id")?.[1] as string[];
        return { data: box.filter((r) => ids.includes(r.athlete_id)), error: null };
      }
      if (table === "sports_result_progress") {
        const ids = filters.find(([k]) => k === "game_id")?.[1] as string[];
        return {
          data: ids.filter((id) => id !== "g4").map((game_id) => ({ game_id })),
          error: null,
        };
      }
      throw Error("unexpected table " + table);
    };
    return chain;
  };
  return {
    rpc: async (name: string) =>
      name === "sports_home"
        ? { data: { ...page, access: opts.allowed !== false }, error: null }
        : { data: { skaters }, error: null },
    from: builder,
  } as never;
}

test("NHL rows score recorded finals by athlete ID, with pushes apart from misses", async () => {
  const sheet = await loadNhlCheatSheet(fakeDb(), asOf);
  assert.equal(sheet.slate, "2026-12-18");
  const shotsOver = sheet.rows.find(
    (r) => r.player === "Rowan Fixture" && r.market === "shots" && r.side === "over",
  );
  // 3, 2, 5 shots against 2.5: two over, one under; the unrecorded 9-shot game is ignored.
  assert.deepEqual(
    [shotsOver?.hits, shotsOver?.misses, shotsOver?.pushes, shotsOver?.sample],
    [2, 1, 0, 3],
  );
  assert.equal(shotsOver?.book, "FanDuel");
  assert.equal(shotsOver?.price, -120);
  assert.equal(shotsOver?.href, "/nhl/games/ccc-ddd-late");
  const goalsUnder = sheet.rows.find(
    (r) => r.player === "Rowan Fixture" && r.market === "goals" && r.side === "under",
  );
  assert.deepEqual([goalsUnder?.hits, goalsUnder?.sample], [2, 3]);
  // The traded skater keeps his history and appears for his new game.
  assert.ok(sheet.rows.some((r) => r.player === "Casey Example" && r.gameId === "later" && r.sample === 1));
  assert.equal(sheet.teamUnverified, 2);
  await assert.rejects(loadNhlCheatSheet(fakeDb({ allowed: false }), asOf));
});

test("NHL PNG is titled for hockey and keeps the same row fields", () => {
  const svg = buildCheatSheetExportSvg({
    sport: "nhl",
    slate: "2026-12-18",
    filters: "Full Game · Recent form",
    rows: [
      {
        id: "x", gameId: "late", player: "Rowan Fixture", matchup: "CCC @ DDD",
        period: "full", market: "shots", side: "over", line: 2.5, book: "FanDuel",
        price: -120, observedAt: "2026-12-19T02:55:00Z", hits: 2, misses: 1,
        pushes: 0, sample: 3, status: "current",
      },
    ],
  });
  assert.match(svg, /NHL CHEAT SHEET/);
  assert.match(svg, /SHOTS ON GOAL OVERS/);
  assert.match(svg, /OVER 2\.5 SHOTS ON GOAL/);
  assert.match(svg, /FanDuel -120/);
  // NHL rows carry no start time: the matchup panel names the slate's date instead.
  assert.match(svg, />DEC 18, 2026</);
  assert.doesNotMatch(svg, /Tip-off/);
  assert.doesNotMatch(svg, /My NBA Cheat Sheet/);
});

test("NHL sheet: signed-out, non-member and unverified-age users get no JSON or PNG", async () => {
  const original = globalThis.fetch;
  let allowed = false,
    verified = true,
    researchReads = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const headers = new Headers(input instanceof Request ? input.headers : init?.headers);
    assert.equal(headers.get("authorization"), "Bearer synthetic");
    if (url.pathname === "/auth/v1/user")
      return Response.json({ id: "reader", email_confirmed_at: "2026-01-01T00:00:00Z" });
    if (url.pathname.endsWith("/membership_status")) return Response.json({ allowed });
    if (url.pathname.endsWith("/age_verification_status"))
      return Response.json({ required: true, verified });
    researchReads++;
    return Response.json([]);
  };
  try {
    const { GET } = await import("../src/app/api/nhl/cheat-sheet/route");
    for (const suffix of ["", "?format=png"]) {
      const anonymous = await GET(new Request("https://example.invalid/api/nhl/cheat-sheet" + suffix));
      assert.equal(anonymous.status, 401);
    }
    for (const [member, age] of [[false, true], [true, false]] as const) {
      allowed = member;
      verified = age;
      for (const suffix of ["", "?format=png"]) {
        const r = await GET(
          new Request("https://example.invalid/api/nhl/cheat-sheet" + suffix, {
            headers: { authorization: "Bearer synthetic" },
          }),
        );
        assert.equal(r.status, 403);
        assert.equal(r.headers.get("cache-control"), "private, no-store");
      }
    }
    assert.equal(researchReads, 0);
  } finally {
    globalThis.fetch = original;
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {
  buildCheatSheetRow,
  type SheetAppearance,
  type SheetLine,
} from "../src/lib/nba-cheat-sheet-scoring";
import {
  buildCheatSheetExportSvg,
  renderCheatSheetExportPng,
} from "../src/lib/cheat-sheet-export";
import {
  sheetFilters,
  retainSheetFilters,
  sheetRows,
  sheetQuery,
  sheetSteps,
  reconcileSheetFilters,
  type CheatSheetFilters,
  type CheatSheetRow,
} from "../src/lib/nba-cheat-sheet-contract";

const asOf = Date.parse("2026-12-17T20:00:00Z");
const line: SheetLine = {
  gameId: "today",
  athleteId: "a",
  market: "points",
  period: "full",
  side: "under",
  line: 25,
  quote: {
    book: "Fixture Book",
    price: -110,
    observedAt: "2026-12-17T19:55:00Z",
  },
};
const g = (
  gameId: string,
  value: number | null,
  period: SheetAppearance["period"] = "full",
): SheetAppearance => ({
  gameId,
  value,
  period,
  athleteId: "a",
  market: "points",
  completedAt: "2026-12-16T20:00:00Z",
});
const row: CheatSheetRow = {
  id: "one",
  gameId: "today",
  player: "Fixture <Player>",
  matchup: "A @ B",
  period: "full",
  market: "points",
  side: "under",
  line: 25,
  book: "Fixture Book",
  price: -110,
  observedAt: "2026-12-17T19:55:00Z",
  hits: 1,
  misses: 1,
  pushes: 1,
  sample: 3,
  status: "current",
};
test("scoring excludes missing and Q1 observations; pushes are not unders", () => {
  const score = buildCheatSheetRow(
    line,
    [g("a", 23), g("b", 25), g("c", 27), g("d", null), g("e", 2, "q1")],
    { asOf, maxAgeMs: 3_600_000 },
  );
  assert.deepEqual(
    [score?.hits, score?.misses, score?.pushes, score?.sample, score?.missing],
    [1, 1, 1, 3, 1],
  );
});
test("stale/future quote handling and verified quarter scope", () => {
  assert.equal(
    buildCheatSheetRow(line, [], { asOf, maxAgeMs: 1 })?.price,
    null,
  );
  assert.equal(
    buildCheatSheetRow(line, [], { asOf, maxAgeMs: 1 })?.status,
    "stale",
  );
  assert.equal(
    buildCheatSheetRow(line, [], { asOf: asOf - 3600000, maxAgeMs: 3_600_000 })
      ?.status,
    "unavailable",
  );
  assert.equal(
    buildCheatSheetRow({ ...line, period: "q1", market: "threes" }, [], {
      asOf,
      maxAgeMs: 1,
    }),
    null,
  );
  assert.equal(
    buildCheatSheetRow(
      { ...line, period: "q1", quote: null },
      [g("a", 2, "q1")],
      { asOf, maxAgeMs: 1 },
    )?.status,
    "reference",
  );
});
test("conflicting duplicate appearance never turns into a hit", () => {
  assert.equal(
    buildCheatSheetRow(line, [g("a", 24), g("a", 26)], {
      asOf,
      maxAgeMs: 3_600_000,
    })?.sample,
    0,
  );
});
test("export and page use identical period, side, market and sportsbook filters", () => {
  const filter = sheetFilters(
    new URLSearchParams({
      period: "full",
      book: "Fixture Book",
      side: "under",
      market: "points",
      min: "0",
    }),
  );
  assert.ok(filter);
  assert.deepEqual(
    sheetRows(
      [
        row,
        { ...row, id: "two", period: "q1" },
        { ...row, id: "three", side: "over" },
      ],
      filter,
    ),
    [row],
  );
  assert.equal(sheetFilters(new URLSearchParams({ period: "garbage" })), null);
});
test("branded PNG carries provenance and hides stale prices", async () => {
  const input = {
    slate: "2026-12-17",
    filters: "Full Game · Recent form",
    rows: [row, { ...row, price: -999, status: "stale" } as CheatSheetRow],
  };
  const svg = buildCheatSheetExportSvg(input);
  assert.match(svg, /VEGAS QUANT/);
  assert.match(svg, /NBA CHEAT SHEET/);
  assert.match(svg, /Fixture &lt;Player&gt;/);
  assert.match(svg, /Fixture Book -110/);
  assert.doesNotMatch(svg, /-999/);
  // A stale row keeps its sportsbook name, as on the page, with the price withheld.
  assert.match(svg, />Fixture Book<\/text><text[^>]*>Last recorded · price withheld</);
  // Pushes stay separate from misses.
  assert.match(svg, />1\/3</);
  assert.match(svg, /Missed 1 · 1 push\./);
  // A long sheet becomes the board layout, with the same provenance on every row.
  const board = buildCheatSheetExportSvg({
    ...input,
    rows: Array.from({ length: 6 }, (_, i) =>
      i % 2 ? ({ ...row, id: `s${i}`, price: -999, status: "stale" } as CheatSheetRow) : { ...row, id: `c${i}` },
    ),
  });
  assert.match(board, /THE READ/);
  assert.match(board, /Last recorded · price withheld/);
  assert.doesNotMatch(board, /-999/);
  assert.match(board, /1 \+ 1P/);
  const png = await renderCheatSheetExportPng(input);
  const meta = await sharp(png).metadata();
  assert.equal(meta.format, "png");
  assert.equal(meta.width, 1200);
});

test("anonymous data and PNG requests fail before reading member research", async () => {
  const { GET } = await import("../src/app/api/nba/cheat-sheet/route");
  for (const suffix of ["", "?format=png"]) {
    const response = await GET(
      new Request("https://example.invalid/api/nba/cheat-sheet" + suffix),
    );
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
});


test("refresh keeps available selections and clears an outgoing game", () => {
  const updated = { ...row, gameId: "next", price: -115 };
  const filters: CheatSheetFilters = {
    period: row.period, games: [row.gameId], markets: [row.market],
    side: row.side, books: [row.book ?? ""], min: 0, basis: "recent", lines: "main",
  };
  assert.deepEqual(retainSheetFilters([row], filters), filters);
  const retained = retainSheetFilters([updated], filters);
  assert.deepEqual(retained, { ...filters, games: [] });
  assert.deepEqual(sheetRows([updated], retained), [updated]);
  assert.equal(retainSheetFilters([updated], { ...filters, period: "q1" }).period, "q1");
});


test("a late-evening sheet anchors to tomorrow after the last tipoff", async () => {
  const { nextUpcomingGame } = await import("../src/lib/nba-tonight");
  const now = Date.parse("2026-12-18T03:30:00Z"); // Thu 10:30 p.m. Eastern
  const pool = [
    { id: "started", tipoff: "2026-12-18T03:00:00Z", tipoff_tbd: false },
    { id: "unknown", tipoff: "2026-12-18T04:00:00Z", tipoff_tbd: true },
    { id: "next", tipoff: "2026-12-19T00:00:00Z", tipoff_tbd: false },
  ];
  assert.equal(nextUpcomingGame(pool, now)?.id, "next");
  assert.equal(nextUpcomingGame(pool.slice(0, 2), now), undefined);
});

test("current team needs a sportsbook listing for tonight, never the last box-score team", async () => {
  const { verifiedGamePlayers } = await import("../src/lib/nba-cheat-sheet-loader");
  const p = (athlete_id: string, player: string, team: string, min: number) =>
    ({
      athlete_id, player, team, min, position: null, gp: 2, pts: 10, reb: 4, ast: 3,
      dd: 0, tpm: 1, tpa: 3, tpaGames: 2,
      games: [
        { game: `${athlete_id}-g2`, team, at: "2026-12-16T00:00:00Z", pts: 10, reb: 4, ast: 3, min },
        { game: `${athlete_id}-g1`, team: "Former Fixtures", at: "2026-12-14T00:00:00Z", pts: 12, reb: 5, ast: 2, min },
      ],
    }) as import("../src/lib/nba-research-tab").PlayerLine;
  const games = [
    { id: "g-old", away_team: "Old Town", home_team: "East Side" },
    { id: "g-new", away_team: "New City", home_team: "West Side" },
  ];
  const players = [
    // Traded: last box score was for Old Town, the book lists him in New City's game tonight.
    p("traded", "Rowan Fixture", "Old Town", 30),
    // Departed and not listed anywhere tonight: left out of Old Town's game.
    p("departed", "Ellis Sample", "Old Town", 28),
    p("staying", "Casey Example", "Old Town", 26),
    p("twice", "Jordan Placeholder", "East Side", 24),
    p("same-a", "Morgan Test", "West Side", 22),
    p("same-b", "Morgan Test", "New City", 20),
  ];
  const listing = (...names: string[]) => ({
    observed_at: "2026-12-18T15:00:00Z",
    payload: {
      book: "Fixture Book",
      market: "player_points",
      outcomes: names.flatMap((description) => [
        { name: "Over", description, point: 10.5, price: -110 },
        { name: "Under", description, point: 10.5, price: -110 },
      ]),
    },
  });
  const { byGame, unverified } = verifiedGamePlayers(
    games,
    players,
    new Map([
      ["g-old", [listing("Casey Example", "Jordan Placeholder", "Morgan Test")]],
      ["g-new", [listing("Rowan Fixture", "Jordan Placeholder", "Morgan Test")]],
    ]),
  );
  assert.deepEqual(byGame.get("g-old")?.map((x) => x.athlete_id), ["staying"]);
  assert.deepEqual(byGame.get("g-new")?.map((x) => x.athlete_id), ["traded"]);
  // The traded player keeps the game he played for his former team.
  assert.deepEqual(
    byGame.get("g-new")?.[0].games.map((g) => g.team),
    ["Old Town", "Former Fixtures"],
  );
  // Departed (no listing), listed in two games, and an ambiguous name are all left out.
  assert.equal(unverified, 4);
  assert.equal(
    verifiedGamePlayers(games, players, undefined).byGame.get("g-old")?.length,
    0,
  );
});

test("history is joined by athlete ID, so former-team games still count", () => {
  const score = buildCheatSheetRow(
    { ...line, side: "over", line: 20 },
    [
      { ...g("former-team-game", 22), athleteId: "a" },
      { ...g("someone-else", 40), athleteId: "b" },
    ],
    { asOf, maxAgeMs: 3_600_000 },
  );
  assert.deepEqual([score?.hits, score?.sample], [1, 1]);
});

test("an 11:30 p.m. Eastern tip that has not started keeps tonight's slate", async () => {
  const { nextUpcomingGame } = await import("../src/lib/nba-tonight");
  const { etDay } = await import("../src/lib/research-hub");
  const now = Date.parse("2026-12-19T04:00:00Z"); // Fri 11:00 p.m. Eastern
  const pool = [
    { id: "late", tipoff: "2026-12-19T04:30:00Z", tipoff_tbd: false },
    { id: "tomorrow", tipoff: "2026-12-20T00:00:00Z", tipoff_tbd: false },
  ];
  const anchor = nextUpcomingGame(pool, now);
  assert.equal(anchor?.id, "late");
  assert.equal(etDay(anchor!.tipoff), etDay("2026-12-19T01:00:00Z"));
  // Once it tips, the sheet moves to the next day's games.
  assert.equal(nextUpcomingGame(pool, Date.parse("2026-12-19T04:31:00Z"))?.id, "tomorrow");
});

test("non-members and unverified ages get neither JSON nor PNG, and no research is read", async () => {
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
    const { GET } = await import("../src/app/api/nba/cheat-sheet/route");
    const get = (suffix: string) =>
      GET(
        new Request("https://example.invalid/api/nba/cheat-sheet" + suffix, {
          headers: { authorization: "Bearer synthetic" },
        }),
      );
    for (const [member, age] of [[false, true], [true, false]] as const) {
      allowed = member;
      verified = age;
      for (const suffix of ["", "?format=png"]) {
        const response = await get(suffix);
        assert.equal(response.status, 403);
        assert.equal(response.headers.get("cache-control"), "private, no-store");
        assert.notEqual(response.headers.get("content-type"), "image/png");
      }
    }
    assert.equal(researchReads, 0);
  } finally {
    globalThis.fetch = original;
  }
});


const all: CheatSheetFilters = {
  period: "full", side: "", games: [], markets: [], books: [], min: 0, basis: "recent", lines: "main",
};
const graded = (id: string, hits: number, sample: number, extra: Partial<CheatSheetRow> = {}) =>
  ({ ...row, id, player: id, hits, misses: sample - hits, pushes: 0, sample, ...extra }) as CheatSheetRow;

test("builder answers: several games, props and books at once", () => {
  const rows = [
    graded("a", 5, 5, { gameId: "g1", market: "points", book: "Book A" }),
    graded("b", 5, 5, { gameId: "g2", market: "rebounds", book: "Book B" }),
    graded("c", 5, 5, { gameId: "g3", market: "assists", book: "Book A" }),
  ];
  assert.deepEqual(
    sheetRows(rows, { ...all, games: ["g1", "g2"] }).map((r) => r.id),
    ["a", "b"],
  );
  assert.deepEqual(
    sheetRows(rows, { ...all, markets: ["points", "assists"], books: ["Book A"] }).map((r) => r.id),
    ["a", "c"],
  );
});

test("100% means every one of at least 5 recorded games; best hit rate sorts first", () => {
  const rows = [
    graded("eight-of-ten", 8, 10),
    graded("four-of-four", 4, 4),
    graded("ten-of-ten", 10, 10),
    graded("five-of-five", 5, 5),
    graded("push", 9, 10, { misses: 0, pushes: 1 }),
  ];
  assert.deepEqual(sheetRows(rows, { ...all, min: 100 }).map((r) => r.id), [
    "ten-of-ten",
    "five-of-five",
  ]);
  assert.deepEqual(sheetRows(rows, { ...all, min: 80 }).map((r) => r.id), [
    "ten-of-ten",
    "five-of-five",
    "push",
    "eight-of-ten",
  ]);
  // Everything: the 4-game record shows, ranked by rate then by the longer record.
  assert.deepEqual(sheetRows(rows, all).map((r) => r.id), [
    "ten-of-ten",
    "five-of-five",
    "four-of-four",
    "push",
    "eight-of-ten",
  ]);
});

test("the page's answers round-trip through the export query exactly", () => {
  const f: CheatSheetFilters = {
    period: "q1",
    side: "over",
    games: ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"],
    markets: ["points", "threes"],
    books: ["Book A", "Book B"],
    min: 80, basis: "recent", lines: "main",
  };
  assert.deepEqual(sheetFilters(sheetQuery(f)), f);
  assert.deepEqual(sheetFilters(sheetQuery(all)), all);
  for (const bad of ["min=50", "game=not-a-uuid", "market=touchdowns", "side=sideways"])
    assert.equal(sheetFilters(new URLSearchParams(bad)), null);
});

test("builder steps only offer games, props and books that meet the hit-rate answer", () => {
  const rows = [
    graded("perfect", 10, 10, { gameId: "g1", market: "points", book: "Book A" }),
    graded("eighty", 8, 10, { gameId: "g2", market: "rebounds", book: "Book B" }),
  ];
  const strict = sheetSteps(rows, { ...all, min: 100 });
  assert.deepEqual([...new Set(strict.live.map((r) => r.gameId))], ["g1"]);
  assert.deepEqual([...new Set(strict.inMarkets.map((r) => r.book))], ["Book A"]);
  assert.equal(sheetSteps(rows, { ...all, min: 80 }).live.length, 2);
});

test("changing an earlier answer drops later picks it took away", () => {
  const rows = [
    graded("p", 10, 10, { gameId: "g1", market: "points", book: "Book A" }),
    graded("r", 10, 10, { gameId: "g2", market: "rebounds", book: "Book B" }),
  ];
  // Points in g1, then back to Games and swap to the rebounds-only g2.
  const swapped = reconcileSheetFilters(rows, {
    ...all, games: ["g2"], markets: ["points"], books: ["Book A"],
  });
  assert.deepEqual(swapped, { ...all, games: ["g2"], markets: [], books: [] });
  assert.deepEqual(sheetRows(rows, swapped).map((r) => r.id), ["r"]);
  // Tightening to 100% drops a game that has no 100% lines.
  const tightened = reconcileSheetFilters(
    [...rows, graded("e", 8, 10, { gameId: "g3" })],
    { ...all, min: 100, games: ["g1", "g3"] },
  );
  assert.deepEqual(tightened.games, ["g1"]);
  // Picks that still have lines stay as chosen.
  const kept = { ...all, games: ["g1"], markets: ["points"], books: ["Book A"] };
  assert.deepEqual(reconcileSheetFilters(rows, kept), kept);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  nhlShotsBoard,
  nhlShotsCoverage,
  nhlShotsCoverageText,
} from "../src/lib/nhl-shots-board";
import {
  projectSkaters,
  rosterCounts,
  type ProjectionInputs,
} from "../src/lib/nhl-projection";
import type { SportPage } from "../src/lib/sport-contract";

// Synthetic fixtures only: made-up teams, skaters and prices.
const now = Date.parse("2026-12-12T20:00:00Z");
const time = (m: number) => new Date(now + m * 60_000).toISOString();
const nhlGame = (id: string, minutes: number) => ({
  id,
  // Only the early game has a slug, so the board shows both Game Room states.
  ...(id === "early" ? { slug: "away-early-at-home-early" } : {}),
  sport: "nhl",
  home: { name: `Home ${id}` },
  away: { name: `Away ${id}` },
  completed: false,
  start_time_tbd: false,
  start_time: time(minutes),
  status: "STATUS_SCHEDULED",
});
const pair = (game: string, player: string, line: number, id: string) =>
  ["Over", "Under"].map((direction, i) => ({
    id: `${id}${i}`,
    sport: "nhl",
    game_id: game,
    book: "FanDuel",
    market: "player_shots_on_goal",
    period: "full_game",
    observed_at: time(-5),
    expires_at: time(15),
    player,
    line,
    direction,
    odds: i ? 105 : -130,
    settlement: "skater_stats_excluding_shootout",
    source: { url: "https://fixture.example/nhl" },
  }));
const page = (markets: unknown[]) =>
  ({
    sport: "nhl",
    access: true,
    games: [nhlGame("late", 240), nhlGame("early", 60)],
    markets,
  }) as unknown as SportPage;
const skater = (
  game_id: string,
  player: string,
  athlete_id: string,
  gp = 20,
) => ({
  game_id,
  athlete_id,
  player,
  team_id: "HOM",
  position: "F" as const,
  gp,
  toi: gp * 1100,
  pp_toi: 0,
  shots: gp * 2,
  goals: gp / 5,
  l5_toi: 1100,
});
const inputs = (...skaters: ReturnType<typeof skater>[]): ProjectionInputs => ({
  league: { F: { toi: 1080 * 1000, shots: 2000, goals: 200 } },
  teams: {},
  games: [
    { game_id: "early", away: "AWY", home: "HOM" },
    { game_id: "late", away: "AWY", home: "HOM" },
  ],
  skaters,
});

test("games run earliest first, rows by highest line, projection beside the line", () => {
  const read = inputs(
    skater("early", "Skater One", "a1"),
    skater("early", "Skater Two", "a2"),
    skater("late", "Skater Three", "a3"),
  );
  const board = nhlShotsBoard(
    page([
      ...pair("late", "Skater Three", 3.5, "c"),
      ...pair("early", "Skater One", 1.5, "a"),
      ...pair("early", "Skater Two", 2.5, "b"),
    ]),
    rosterCounts(read),
    projectSkaters(read),
    now,
  );
  assert.deepEqual(
    board.map((g) => [g.gameId, g.rows.map((r) => r.player)]),
    [
      ["early", ["Skater Two", "Skater One"]],
      ["late", ["Skater Three"]],
    ],
  );
  // Each game links to its Game Room only when the schedule gives its slug.
  assert.deepEqual(
    board.map((g) => g.slug),
    ["away-early-at-home-early", null],
  );
  const row = board[0].rows[0];
  assert.equal(row.line, 2.5);
  assert.equal(row.over, -130);
  assert.equal(row.under, 105);
  assert.ok(row.projected && row.projected.shots > 0 && row.projected.toi > 0);
  assert.equal(board[0].game, "Away early @ Home early");
});

test("a skater not on the roster read, or sharing a name, gets no row", () => {
  const read = inputs(
    skater("early", "Skater One", "a1"),
    skater("early", "Skater One", "a9"),
  );
  const board = nhlShotsBoard(
    page([
      ...pair("early", "Skater One", 2.5, "a"),
      ...pair("early", "Nobody Listed", 2.5, "b"),
    ]),
    rosterCounts(read),
    projectSkaters(read),
    now,
  );
  assert.deepEqual(board, []);
});

test("no roster read yet, no access or no page: an empty board", () => {
  const markets = pair("early", "Skater One", 2.5, "a");
  assert.deepEqual(nhlShotsBoard(page(markets), new Map(), new Map(), now), []);
  assert.deepEqual(nhlShotsBoard(null, new Map(), new Map(), now), []);
  const closed = { ...page(markets), access: false } as SportPage;
  const read = inputs(skater("early", "Skater One", "a1"));
  assert.deepEqual(
    nhlShotsBoard(closed, rosterCounts(read), projectSkaters(read), now),
    [],
  );
});

test("a skater below the projection's sample keeps his line without a projection", () => {
  const read = inputs(skater("early", "Skater One", "a1", 1));
  const [g] = nhlShotsBoard(
    page(pair("early", "Skater One", 1.5, "a")),
    rosterCounts(read),
    projectSkaters(read),
    now,
  );
  assert.equal(g.rows.length, 1);
  assert.equal(g.rows[0].projected, null);
});

test("coverage counts distinct upcoming games with a visible line, not raw quotes", () => {
  const read = inputs(
    skater("early", "Skater One", "a1"),
    skater("early", "Skater Two", "a2"),
  );
  const p = page([
    ...pair("early", "Skater One", 2.5, "a"),
    ...pair("early", "Skater Two", 2.5, "b"),
    ...pair("late", "Nobody Listed", 2.5, "c"),
  ]);
  p.games.push(
    { ...p.games[0], id: "postponed", status: "STATUS_POSTPONED" },
    { ...p.games[0], id: "started", start_time: time(-1) },
    { ...p.games[0], id: "tbd", start_time_tbd: true },
    { ...p.games[0], id: "early" },
  );
  const coverageAt = (at: number) =>
    nhlShotsCoverage(
      p,
      nhlShotsBoard(p, rosterCounts(read), projectSkaters(read), at),
      at,
    );
  assert.deepEqual(coverageAt(now), { covered: 1, upcoming: 2 });
  assert.equal(
    nhlShotsCoverageText(coverageAt(now)),
    "Current FanDuel shots lines for 1 of 2 upcoming games.",
  );
  assert.deepEqual(coverageAt(now + 15 * 60_000), { covered: 0, upcoming: 2 });
  assert.match(
    nhlShotsCoverageText(coverageAt(now + 15 * 60_000)),
    /No current FanDuel shots lines/,
  );
  assert.equal(
    nhlShotsCoverageText(coverageAt(now + 240 * 60_000)),
    "No upcoming games on this board.",
  );
});

import { finderRows, easternDay } from "../src/lib/nhl-desk";
import { scorerReads, type ScorerRow } from "../src/lib/nhl-scorers";

test("NHL Desk isolates the game, latest paired legs and research-only goal history", () => {
  const read = inputs(skater("early", "Skater One", "1"));
  const model = {
    roster: rosterCounts(read),
    projections: projectSkaters(read),
    skaters: read.skaters,
  };
  const p = page([
    ...pair("early", "Skater One", 2.5, "1"),
    ...pair("late", "Skater Two", 1.5, "2").map((m) => ({
      ...m,
      market: "player_points",
    })),
  ]);
  const scorer = {
    game_id: "early",
    start_time: time(60),
    player: "Skater One",
    odds: 150,
    observed_at: time(-1),
    expires_at: time(15),
    in_latest_snapshot: true,
    l10_gp: 7,
    l10_scored: 2,
  } as ScorerRow;
  const board = { failed: false, rows: scorerReads([scorer]) };
  const rows = finderRows(p, p.games, board, model, now);
  assert.equal(rows.length, 3);
  assert.ok(rows.find((x) => x.stat === "SOG")?.projection?.shots);
  assert.equal(rows.find((x) => x.stat === "Anytime")?.leg, undefined);
  assert.equal(rows.find((x) => x.stat === "Anytime")?.scorer?.l10_gp, 7);
  assert.equal(rows.find((x) => x.stat === "PTS")?.projection, null);
  assert.deepEqual(
    finderRows(p, [p.games[0]], board, model, now).map((x) => x.stat),
    ["PTS"],
  );
  assert.equal(
    finderRows(p, p.games, { ...board, failed: true }, model, now).length,
    2,
  );
  assert.equal(
    finderRows(p, p.games, board, { ...model, roster: new Map() }, now).some(
      (x) => x.stat === "SOG",
    ),
    false,
  );
  assert.deepEqual(
    finderRows({ ...p, access: false }, p.games, board, model, now),
    [],
  );
  const expired = now + 15 * 60000;
  const history = finderRows(p, p.games, board, model, expired);
  assert.equal(history.length, 3);
  assert.ok(
    history.every((r) => !r.leg && r.recordedAt === time(r.scorer ? -1 : -5)),
  );
  assert.deepEqual(history.find((r) => r.stat === "SOG")?.quote, {
    line: 2.5,
    over: -130,
    under: 105,
  });
  assert.equal(
    finderRows(p, p.games, board, model, now + 60 * 60000).length,
    1,
  );
  assert.deepEqual(
    finderRows({ ...p, access: false }, p.games, board, model, expired),
    [],
  );
  const withdrawn = {
    failed: false,
    rows: scorerReads([{ ...scorer, in_latest_snapshot: false }]),
  };
  const older = pair("early", "Skater One", 2.5, "a");
  const newer = { ...older[0], observed_at: time(-2) };
  assert.deepEqual(
    finderRows(page([...older, newer]), p.games, withdrawn, model, expired),
    [],
  );
  assert.deepEqual(
    finderRows(
      page(older),
      p.games,
      withdrawn,
      { ...model, roster: new Map() },
      expired,
    ),
    [],
  );
  assert.deepEqual(
    finderRows(
      page([...older, ...pair("early", "Skater One", 3.5, "b")]),
      p.games,
      withdrawn,
      model,
      expired,
    ),
    [],
  );
  const missingMarket = page([
    ...older.map((m) => ({
      ...m,
      source: { ...m.source, retrieved_at: time(-4) },
    })),
    {
      ...newer,
      market: "player_points",
      source: { ...newer.source, retrieved_at: time(-1) },
    },
  ]);
  assert.deepEqual(
    finderRows(missingMarket, p.games, withdrawn, model, expired),
    [],
  );
  const refreshed = page(
    older.map((m) => ({ ...m, observed_at: time(14), expires_at: time(44) })),
  );
  const mixed = finderRows(refreshed, p.games, board, model, expired);
  assert.ok(mixed[0].leg && !mixed[0].recordedAt);
  assert.ok(mixed[1].recordedAt && !mixed[1].leg);
  assert.equal(easternDay("2026-12-14T02:00:00Z"), "Dec 13, 2026");
});

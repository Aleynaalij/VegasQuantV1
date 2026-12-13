import { test } from "node:test";
import assert from "node:assert/strict";
import { nhlShotsBoard } from "../src/lib/nhl-shots-board";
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

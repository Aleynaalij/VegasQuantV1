import { test } from "node:test";
import assert from "node:assert/strict";
import { nhlSogLines, sogLineFor } from "../src/lib/nhl-sog-lines";
import type { SportPage } from "../src/lib/sport-contract";

const now = Date.parse("2026-12-12T20:00:00Z");
const time = (m: number) => new Date(now + m * 60_000).toISOString();
const game = {
  id: "g1",
  sport: "nhl",
  home: { name: "Toronto Maple Leafs" },
  away: { name: "Boston Bruins" },
  completed: false,
  start_time_tbd: false,
  start_time: time(120),
  status: "STATUS_SCHEDULED",
};
const quote = {
  id: "q",
  sport: "nhl",
  game_id: game.id,
  book: "FanDuel",
  market: "player_shots_on_goal",
  period: "full_game",
  observed_at: time(-5),
  expires_at: time(15),
  player: "Skater One",
  line: 2.5,
  settlement: "skater_stats_excluding_shootout",
  source: { url: "https://fixture.example/nhl" },
};
const pair = (over: Record<string, unknown> = {}, id = "a") => [
  { ...quote, id: `${id}o`, direction: "Over", odds: -130, ...over },
  { ...quote, id: `${id}u`, direction: "Under", odds: 105, ...over },
];
const page = (markets: unknown[], extra: Record<string, unknown> = {}) =>
  ({
    sport: "nhl",
    access: true,
    games: [game],
    markets,
    ...extra,
  }) as unknown as SportPage;

test("a current two-sided FanDuel shots line is keyed by game and name", () => {
  const lines = nhlSogLines(page(pair()), now);
  const l = sogLineFor(lines, "g1", "SKATER  one", now);
  assert.deepEqual(l, {
    line: 2.5,
    over: -130,
    under: 105,
    until: Date.parse(time(15)),
  });
  assert.equal(sogLineFor(lines, "g2", "Skater One", now), null);
  // Past its expiry the card drops it, even before the next read.
  assert.equal(sogLineFor(lines, "g1", "Skater One", now + 16 * 60_000), null);
});

test("no line without membership, one side, or before the migration's market exists", () => {
  assert.equal(nhlSogLines(page(pair(), { access: false }), now).size, 0);
  assert.equal(nhlSogLines(page(pair().slice(0, 1)), now).size, 0);
  assert.equal(
    nhlSogLines(page(pair({ market: "player_points" })), now).size,
    0,
  );
  assert.equal(nhlSogLines(null, now).size, 0);
});

test("two different current lines for one skater show neither", () => {
  const lines = nhlSogLines(
    page([...pair(), ...pair({ line: 3.5 }, "b")]),
    now,
  );
  assert.equal(sogLineFor(lines, "g1", "Skater One", now), null);
});

test("started games and older pulls never show", () => {
  assert.equal(
    nhlSogLines(
      page(pair(), { games: [{ ...game, start_time: time(-1) }] }),
      now,
    ).size,
    0,
  );
  // A newer pull for the game without this skater withdraws his older line.
  const lines = nhlSogLines(
    page([
      ...pair(),
      ...pair({ player: "Skater Two", observed_at: time(-1) }, "b"),
    ]),
    now,
  );
  assert.equal(sogLineFor(lines, "g1", "Skater One", now), null);
  assert.ok(sogLineFor(lines, "g1", "Skater Two", now));
});

test("the card shows VQ's shots beside the line and says it is not a signal", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync("src/components/sport/nhl-player-rail.tsx", "utf8");
  assert.match(src, /VQ projects/);
  assert.match(src, /FanDuel line/);
  assert.match(src, /is not a signal/);
});

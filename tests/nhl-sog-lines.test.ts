import { test } from "node:test";
import assert from "node:assert/strict";
import { nhlSogLines, sogLineFor } from "../src/lib/nhl-sog-lines";
import {
  projectSkaters,
  projectionFor,
  rosterCounts,
  type ProjectionInputs,
} from "../src/lib/nhl-projection";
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

const skater = (player: string, athlete_id: string, gp = 20) => ({
  game_id: "g1",
  athlete_id,
  player,
  team_id: "TOR",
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
  games: [{ game_id: "g1", away: "BOS", home: "TOR" }],
  skaters,
});
const ROSTER = rosterCounts(
  inputs(skater("Skater One", "a1"), skater("Skater Two", "a2")),
);

test("a current two-sided FanDuel shots line is keyed by game and name", () => {
  const lines = nhlSogLines(page(pair()), now);
  const l = sogLineFor(lines, ROSTER, "g1", "SKATER  one", now);
  assert.deepEqual(l, {
    line: 2.5,
    over: -130,
    under: 105,
    until: Date.parse(time(15)),
  });
  assert.equal(sogLineFor(lines, ROSTER, "g2", "Skater One", now), null);
  // Past its expiry the card drops it, even before the next read.
  assert.equal(
    sogLineFor(lines, ROSTER, "g1", "Skater One", now + 16 * 60_000),
    null,
  );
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
  assert.equal(sogLineFor(lines, ROSTER, "g1", "Skater One", now), null);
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
  assert.equal(sogLineFor(lines, ROSTER, "g1", "Skater One", now), null);
  assert.ok(sogLineFor(lines, ROSTER, "g1", "Skater Two", now));
});

test("same-name skaters: one valid pair shows on neither card, a unique name keeps its line", () => {
  // Two different athletes on one team share a name; one is below the model's sample minimum.
  const game = inputs(
    skater("Skater One", "a1"),
    skater("Skater One", "a9", 1),
    skater("Skater Two", "a2"),
  );
  const roster = rosterCounts(game);
  const lines = nhlSogLines(
    page([...pair(), ...pair({ player: "Skater Two" }, "b")]),
    now,
  );
  assert.equal(lines.size, 2, "both pairs are valid FanDuel quotes");
  assert.equal(sogLineFor(lines, roster, "g1", "Skater One", now), null);
  // No projection either (#394), so the card shows neither number for him.
  assert.equal(projectionFor(projectSkaters(game), "g1", "Skater One"), null);
  // The uniquely resolved control keeps its line and its projection.
  assert.equal(sogLineFor(lines, roster, "g1", "Skater Two", now)?.line, 2.5);
  assert.ok(projectionFor(projectSkaters(game), "g1", "Skater Two"));
});

test("no roster read, or a name not on either team, shows no line", () => {
  const lines = nhlSogLines(page(pair()), now);
  assert.equal(sogLineFor(lines, new Map(), "g1", "Skater One", now), null);
  const other = rosterCounts(inputs(skater("Someone Else", "a5")));
  assert.equal(sogLineFor(lines, other, "g1", "Skater One", now), null);
  // The same athlete listed twice (traded mid-season, both rows) is still one skater.
  const traded = rosterCounts(
    inputs(skater("Skater One", "a1"), skater("Skater One", "a1")),
  );
  assert.ok(sogLineFor(lines, traded, "g1", "Skater One", now));
});

test("the card shows VQ's shots beside the line and says it is not a signal", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync("src/components/sport/nhl-player-rail.tsx", "utf8");
  assert.match(src, /VQ projects/);
  assert.match(src, /FanDuel line/);
  assert.match(src, /is not a signal/);
});

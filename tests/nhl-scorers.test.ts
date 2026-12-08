import assert from "node:assert/strict";
import test from "node:test";
import {
  byGame,
  implied,
  scorerReads,
  type ScorerRow,
} from "../src/lib/nhl-scorers";

const row = (o: Partial<ScorerRow>): ScorerRow => ({
  game_id: "g1",
  start_time: "2026-12-08T00:00:00Z",
  away: "SEA",
  home: "VAN",
  player: "Sample Wing",
  odds: 200,
  observed_at: "2026-12-07T20:00:00Z",
  athlete_id: "1",
  team_abbr: "SEA",
  gp: 20,
  scored: 8,
  goals: 10,
  l10_gp: 10,
  l10_scored: 4,
  toi: 18.1,
  ...o,
});

test("converts American odds to implied chance", () => {
  assert.deepEqual(implied(200), 33.3);
  assert.deepEqual(implied(100), 50);
  assert.deepEqual(implied(-150), 60);
});
test("puts his scoring rate beside the price and flags small samples", () => {
  const [a, b, c] = scorerReads([
    row({}),
    row({ gp: 4, scored: 1 }),
    row({ gp: 0, scored: 0, team_abbr: null }),
  ]);
  assert.deepEqual([a.rate, a.implied, a.gap, a.small], [40, 33.3, 6.7, false]);
  assert.deepEqual([b.rate, b.small], [25, true]);
  assert.deepEqual([c.rate, c.gap, c.small], [null, null, true]);
});
test("groups by game in start order, shortest price first", () => {
  const games = byGame(
    scorerReads([
      row({ game_id: "late", start_time: "2026-12-08T03:00:00Z", odds: 150 }),
      row({ player: "Long", odds: 400 }),
      row({ player: "Short", odds: 120 }),
    ]),
  );
  assert.deepEqual(
    games.map((g) => g.map((r) => r.player)),
    [["Short", "Long"], ["Sample Wing"]],
  );
});

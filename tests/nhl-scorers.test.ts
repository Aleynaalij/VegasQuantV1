import assert from "node:assert/strict";
import test from "node:test";
import {
  byGame,
  implied,
  receiveScorerBoard,
  scorerQuoteDeadline,
  SCORER_PRICE_MAX_AGE_MS,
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
  expires_at: "2026-12-07T20:30:00Z",
  in_latest_snapshot: true,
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

test("a stored quote expires in an open board and remains expired on a new load", () => {
  const observed = Date.parse("2026-12-07T20:00:00Z");
  const expires = observed + SCORER_PRICE_MAX_AGE_MS;
  const initial = { rows: null, failed: false };
  const opened = receiveScorerBoard(initial, [row({})]);
  const [quote] = opened.rows!;
  assert.equal(scorerQuoteDeadline(quote, expires - 1), expires);
  assert.equal(scorerQuoteDeadline(quote, expires), null);
  const reloaded = receiveScorerBoard(initial, [row({})]);
  assert.equal(scorerQuoteDeadline(reloaded.rows![0], expires + 1), null);
  assert.equal(reloaded.rows![0].rate, 40);

  const refreshed = receiveScorerBoard(opened, [
    row({
      observed_at: new Date(expires).toISOString(),
      expires_at: new Date(expires + SCORER_PRICE_MAX_AGE_MS).toISOString(),
      odds: 220,
    }),
  ]);
  assert.ok(scorerQuoteDeadline(refreshed.rows![0], expires + 1));
  assert.equal(refreshed.rows![0].odds, 220);
  assert.equal(refreshed.rows![0].rate, 40);
});

test("never marks future, malformed, or post-start observations current", () => {
  const now = Date.parse("2026-12-07T20:15:00Z");
  assert.equal(scorerQuoteDeadline(row({ observed_at: "invalid" }), now), null);
  assert.equal(
    scorerQuoteDeadline(row({ observed_at: "2026-12-07T20:16:00Z" }), now),
    null,
  );
  assert.equal(
    scorerQuoteDeadline(row({ start_time: "2026-12-07T20:15:00Z" }), now),
    null,
  );
});

test("an empty read is distinct from failure, repeated failures are stable, and reads recover", () => {
  const initial = { rows: null, failed: false };
  const empty = receiveScorerBoard(initial, []);
  assert.deepEqual(empty, { rows: [], failed: false });
  const loaded = receiveScorerBoard(empty, [row({})]);
  const failed = receiveScorerBoard(loaded, null);
  assert.equal(failed.failed, true);
  assert.equal(failed.rows, loaded.rows);
  assert.equal(receiveScorerBoard(failed, null), failed);
  assert.deepEqual(receiveScorerBoard(failed, []), empty);
  const recovered = receiveScorerBoard(failed, [row({ odds: 220 })]);
  assert.equal(recovered.failed, false);
  assert.equal(recovered.rows![0].odds, 220);
});

test("a withdrawn player has no current quote before its original expiry", () => {
  const now = Date.parse("2026-12-07T20:11:00Z");
  assert.ok(scorerQuoteDeadline(row({}), now));
  assert.equal(
    scorerQuoteDeadline(row({ in_latest_snapshot: false }), now),
    null,
  );
  assert.equal(
    scorerQuoteDeadline(row({ in_latest_snapshot: undefined }), now),
    null,
  );
});

import assert from "node:assert/strict";
import test from "node:test";
import { prepareSoccerPilotBatches, soccerRecentForm, soccerTotalQuotes } from "../src/lib/soccer-research";

test("keeps only exact paired shots-on-target quotes", () => {
  const over = { name: "Over", description: "Player A", point: 1.5, price: 105 };
  const under = { ...over, name: "Under", price: -125 };
  assert.equal(soccerTotalQuotes("player_shots_on_target", [over, under]).length, 1);
  assert.deepEqual(soccerTotalQuotes("player_shots_on_target", [over, { ...under, point: 0.5 }]), []);
  assert.deepEqual(soccerTotalQuotes("player_shots_on_target", [over, under, under]), []);
  assert.deepEqual(soccerTotalQuotes("booking_points", [over, under]), []);
});

test("calculates regulation form from unique matches before kickoff", () => {
  const match = { id: "a", kickoff: "2026-11-01", regulation: { scored: 2, conceded: 1 } };
  const result = soccerRecentForm([
    match, match,
    { ...match, id: "b", regulation: { scored: 1, conceded: 1 } },
    { ...match, id: "c", regulation: null },
    { ...match, id: "d", kickoff: "2026-12-02" },
  ], "2026-12-02");
  assert.equal(result?.sampleSize, 2);
  assert.equal(result?.goalsPerMatch, 2.5);
  assert.equal(result?.goalsConcededPerMatch, 1);
  assert.equal(result?.over15, 1);
  assert.equal(result?.over25, 0.5);
  assert.equal(soccerRecentForm([], "2026-12-02"), null);
});

test("requires explicit card-count settlement", () => {
  const pair = [
    { name: "Over", point: 3.5, price: -110 },
    { name: "Under", point: 3.5, price: -110 },
  ];
  assert.deepEqual(soccerTotalQuotes("alternate_totals_cards", pair), []);
  assert.deepEqual(soccerTotalQuotes("alternate_totals_cards", pair, "booking_points"), []);
  assert.equal(soccerTotalQuotes("alternate_totals_cards", pair, "count").length, 1);
});

test("preflights both FanDuel markets and identifies the failing market without returning quotes", () => {
  const time = "2026-12-04T22:19:00Z";
  const now = Date.parse(time);
  const goals = { key: "totals", last_update: time, outcomes: [
    { name: "Over", point: 2.5, price: -110 },
    { name: "Under", point: 2.5, price: -110 },
  ] };
  const missingTimestamp = { key: "alternate_totals_corners", outcomes: [] };
  assert.deepEqual(prepareSoccerPilotBatches({ markets: [goals, missingTimestamp] }, now),
    { ok: false, market: "match_corners", reason: "timestamp_unverified" });
  assert.deepEqual(prepareSoccerPilotBatches({ markets: [goals, { ...missingTimestamp, last_update: "2026-12-04T12:00:00Z" }] }, now),
    { ok: false, market: "match_corners", reason: "timestamp_stale" });
  assert.deepEqual(prepareSoccerPilotBatches({ markets: [goals, { ...missingTimestamp, last_update: time, outcomes: [null] }] }, now),
    { ok: false, market: "match_corners", reason: "invalid_outcomes" });
  const absentCorners = prepareSoccerPilotBatches({ last_update: time, markets: [goals] }, now);
  assert.equal(absentCorners.ok, true);
  if (absentCorners.ok) assert.deepEqual(absentCorners.batches.map(batch => batch.quotes.length), [1, 0]);
});

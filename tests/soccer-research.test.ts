import assert from "node:assert/strict";
import test from "node:test";
import { soccerRecentForm, soccerTotalQuotes } from "../src/lib/soccer-research";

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

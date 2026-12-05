import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { prepareSoccerPilotBatches, soccerOutcomeShapes, soccerPilotBooks, soccerRecentForm, soccerTotalQuotes } from "../src/lib/soccer-research";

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
  if (absentCorners.ok) assert.deepEqual(absentCorners.batches.map(batch => batch.quotes.length), [1, 0, 0]);
});

test("pilot diagnostics tell an absent corners market from one whose outcomes were all left out", () => {
  const time = "2026-12-04T22:33:12Z";
  const now = Date.parse(time) + 30_000;
  const goals = { key: "totals", last_update: time, outcomes: [
    { name: "Over", point: 3.5, price: 210 },
    { name: "Under", point: 3.5, price: -265 },
  ] };
  const corners = (outcomes: object[]) => ({ key: "alternate_totals_corners", last_update: time, outcomes });
  const run = (markets: object[]) => {
    const r = prepareSoccerPilotBatches({ last_update: time, markets }, now);
    assert.equal(r.ok, true);
    return r.ok ? r.batches : [];
  };

  // Absent: the vendor sent no corners market; the batch is dated by the book's timestamp.
  const [g, absent] = run([goals]);
  assert.deepEqual([g.quotes.length, g.diagnostics.present, g.diagnostics.timestamp], [1, true, "market"]);
  assert.deepEqual(
    [absent.quotes.length, absent.diagnostics.present, absent.diagnostics.timestamp, absent.diagnostics.outcomes],
    [0, false, "book", 0],
  );

  // Present but one-sided (alternate Overs only): every line is unpaired, nothing is stored.
  const [, overs] = run([goals, corners([
    { name: "Over", point: 8.5, price: -150 }, { name: "Over", point: 9.5, price: 110 },
  ])]);
  assert.deepEqual(
    [overs.quotes.length, overs.diagnostics.present, overs.diagnostics.timestamp, overs.diagnostics.over,
      overs.diagnostics.under, overs.diagnostics.unpaired],
    [0, true, "market", 2, 0, 2],
  );

  // Present with a label or unsupported lines/prices: each rule is counted, pairing stays exact.
  const [, odd] = run([goals, corners([
    { name: "Over", point: 9.5, price: -110, description: "Corners" },
    { name: "Under", point: 9.5, price: -110, description: "Corners" },
    { name: "Over", point: 9.25, price: -110 },
    { name: "Under", point: 10.5, price: 50 },
    { name: "Exactly", point: 10, price: 400 },
  ])]);
  assert.equal(odd.quotes.length, 0);
  assert.deepEqual(odd.diagnostics.rejected, { name: 1, point: 1, price: 1, player: 2 });

  // A clean pair is kept, with the counts matching the stored quote.
  const [, clean] = run([goals, corners([
    { name: "Over", point: 9.5, price: -115 }, { name: "Under", point: 9.5, price: -105 },
    { name: "Over", point: 10.5, price: 130 },
  ])]);
  assert.deepEqual(clean.quotes, [{ line: 9.5, over_price: -115, under_price: -105 }]);
  assert.deepEqual([clean.diagnostics.paired, clean.diagnostics.unpaired, clean.diagnostics.lines], [1, 1, 2]);
});

test("pilot diagnostics show what separates duplicate corner outcomes, without values", () => {
  const time = "2026-12-05T12:24:13Z";
  const now = Date.parse(time) + 30_000;
  const goals = { key: "totals", last_update: time, outcomes: [
    { name: "Over", point: 1.5, price: -300 }, { name: "Under", point: 1.5, price: 230 },
  ] };
  // The 12:26 UTC shape: no labels, several Overs/Unders on one line. Pairing must not guess.
  const corners = { key: "alternate_totals_corners", last_update: time, outcomes: [
    { name: "Over", point: 9.5, price: -110, link: "x" }, { name: "Over", point: 9.5, price: 120, link: "y" },
    { name: "Under", point: 9.5, price: -120 }, { name: "Under", point: 9.5, price: -120 },
    { name: "Over", point: 10.5, price: 150 }, { name: "Under", point: 10.5, price: -190 },
  ] };
  const r = prepareSoccerPilotBatches({ last_update: time, markets: [goals, corners] }, now);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  const d = r.batches[1].diagnostics;
  assert.deepEqual(r.batches[1].quotes, [{ line: 10.5, over_price: 150, under_price: -190 }]);
  assert.deepEqual(d.duplicates, { overLines: 1, underLines: 1, samePrice: 1, differentPrice: 1, maxPerSide: 2 });
  assert.deepEqual(d.outcomeShapes, { "link,name,point,price": 2, "name,point,price": 4 });
  assert.deepEqual(d.marketFields, ["key", "last_update", "outcomes"]);
  // Field names only: no prices, points, link values or labels leak into diagnostics.
  const text = JSON.stringify(r.batches.map(batch => batch.diagnostics));
  for (const value of ["-110", "120", "9.5", "\"x\"", "\"y\""]) assert.ok(!text.includes(value), value);
  // Unexpected or unsafe field names are masked and the shape list is capped.
  assert.deepEqual(soccerOutcomeShapes([{ "Bad Key": 1, name: "Over" }, null]), { "?,name": 1, none: 1 });
  const many = Array.from({ length: 12 }, (_, i) => ({ [`f${i}`]: 1 }));
  const capped = soccerOutcomeShapes(many);
  assert.equal(Object.keys(capped).length, 9);
  assert.equal(capped.other, 4);
});

test("pilot cards are stored as a card count only when every line passes the card-count check", () => {
  const time = "2026-12-05T12:40:00Z";
  const now = Date.parse(time) + 30_000;
  const goals = { key: "totals", last_update: time, outcomes: [
    { name: "Over", point: 2.5, price: -110 }, { name: "Under", point: 2.5, price: -110 },
  ] };
  const cards = (outcomes: object[]) => ({ key: "alternate_totals_cards", last_update: time, outcomes });
  const run = (outcomes: object[]) => {
    const r = prepareSoccerPilotBatches({ last_update: time, markets: [goals, cards(outcomes)] }, now);
    assert.equal(r.ok, true);
    return r.ok ? r.batches.find(batch => batch.market === "match_cards") : undefined;
  };
  const counted = run([{ name: "Over", point: 4.5, price: -105 }, { name: "Under", point: 4.5, price: -115 }]);
  assert.equal(counted?.market, "match_cards");
  assert.deepEqual(counted?.quotes, [{ line: 4.5, over_price: -105, under_price: -115, card_unit: "count" }]);
  assert.equal(counted?.diagnostics.cardUnit, "count");
  // A booking-points-sized line anywhere in the market means the unit is unverified: nothing is kept.
  const points = run([
    { name: "Over", point: 4.5, price: -105 }, { name: "Under", point: 4.5, price: -115 },
    { name: "Over", point: 35.5, price: -110 }, { name: "Under", point: 35.5, price: -110 },
  ]);
  assert.deepEqual([points?.quotes.length, points?.diagnostics.cardUnit, points?.diagnostics.outcomes], [0, "unverified", 4]);
  // Goals quotes never carry a card unit.
  const r = prepareSoccerPilotBatches({ last_update: time, markets: [goals] }, now);
  if (r.ok) assert.deepEqual(r.batches[0].quotes, [{ line: 2.5, over_price: -110, under_price: -110 }]);
});

test("an absent market with no dated book snapshot is skipped, not stored and not blocking", () => {
  const time = "2026-12-05T12:50:00Z";
  const now = Date.parse(time) + 30_000;
  const goals = { key: "totals", last_update: time, outcomes: [
    { name: "Over", point: 2.5, price: -110 }, { name: "Under", point: 2.5, price: -110 },
  ] };
  const cards = { key: "alternate_totals_cards", last_update: time, outcomes: [
    { name: "Over", point: 4.5, price: -105 }, { name: "Under", point: 4.5, price: -115 },
  ] };
  const r = prepareSoccerPilotBatches({ markets: [goals, cards] }, now);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(r.batches.map(batch => [batch.market, batch.quotes.length]), [["match_goals", 1], ["match_cards", 1]]);
  assert.deepEqual(r.skipped, ["match_corners"]);
  // A present market still needs its own fresh timestamp.
  const undated = prepareSoccerPilotBatches({ markets: [goals, { ...cards, last_update: undefined }] }, now);
  assert.deepEqual(undated, { ok: false, market: "match_cards", reason: "timestamp_unverified" });
  assert.deepEqual(soccerPilotBooks, { fanduel: "FanDuel", draftkings: "DraftKings" });
});

test("the collector logs and returns counts only, never prices, players, the source URL or the key", () => {
  const fn = readFileSync(new URL("../supabase/functions/soccer-sync/index.ts", import.meta.url), "utf8");
  const log = fn.match(/console\.log\(JSON\.stringify\(\{ event: "soccer_pilot_batches", book: bookName, diagnostics, skipped \}\)\)/);
  assert.ok(log, "batch diagnostics are logged");
  assert.match(fn, /\(\{ market, quotes, diagnostics \}\) =>\s*\(\{ market, eligible: quotes\.length, \.\.\.diagnostics \}\)/);
  assert.match(fn, /reply\(\{ book: bookName, inserted, diagnostics, skipped \}\)/);
  assert.match(fn, /markets: "totals,alternate_totals_corners,alternate_totals_cards"/);
  // The book comes only from the fixed pilot list, and is stored under its own name.
  assert.match(fn, /requested === "draftkings" \? "draftkings" : "fanduel"/);
  assert.match(fn, /p_book: bookName/);
  // Freshness and exact pairing are unchanged.
  const lib = readFileSync(new URL("../src/lib/soccer-research.ts", import.meta.url), "utf8");
  assert.match(lib, /observed < now - 3 \* 3600000/);
  assert.match(lib, /over\.length === 1 && under\.length === 1/);
});

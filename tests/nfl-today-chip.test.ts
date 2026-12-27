import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { NFL_TODAY_READ_LIVE, todayAssessments } from "../src/components/nfl-today-chip.tsx";

// Synthetic rows shaped like the published_legs select in home-game-list.tsx.
const now = Date.parse("2026-12-27T17:00:00Z");
const release = "11111111-1111-4111-8111-111111111111";
const game = "22222222-2222-4222-8222-222222222222";
const row = (index: number, name: string, market: string, odds = -200) => ({
  leg_key: `candidate:${release}:${index}`,
  release_id: release,
  leg_index: index,
  game_id: game,
  name,
  market,
  quote: `FanDuel ${odds}`,
  odds,
  quote_observed_at: "2026-12-27T16:50:00Z",
});
const receptions = row(1, "Fixture Receiver", "Full game · 5+ receptions");
const yards = row(2, "Fixture Receiver", "Full game · 40+ receiving yards");
const rushing = row(3, "Fixture Back", "Full game · 20+ rushing yards");
const context = (r: ReturnType<typeof row>, hold = false) => ({
  version: "nfl-today-context-v1",
  gateAccepted: true,
  withdrawn: false,
  identity: {
    legKey: r.leg_key, releaseId: r.release_id, legIndex: r.leg_index, gameId: r.game_id,
    player: r.name, market: r.market, book: "FanDuel", odds: r.odds, quoteObservedAt: r.quote_observed_at,
  },
  publishedAt: "2026-12-27T16:55:00Z",
  kickoff: "2026-12-27T18:00:00Z",
  expiresAt: "2026-12-27T18:00:00Z",
  quoteMatchCount: 1,
  quoteReceipt: {
    id: "33333333-3333-4333-8333-333333333333", fingerprint: "a".repeat(64), isLatest: true, matchesCurrentPrice: true,
    observedAt: r.quote_observed_at, recordedAt: "2026-12-27T16:51:00Z", sourceRecorded: true,
  },
  scouting: { hold, risky: false, availability: null, matchup: { rank: 30, of: 32, games: 14, allowed: 78 }, volume: 6.2, comparableSample: 5 },
});

test("TODAY: no member read is live, so every displayed row is unverified", () => {
  assert.equal(NFL_TODAY_READ_LIVE, false);
  const x = todayAssessments([receptions, yards, rushing], null, now);
  assert.equal(x.size, 3);
  for (const r of [receptions, yards, rushing]) assert.equal(x.get(r.leg_key)?.status, "UNVERIFIED");
  // The UI must not call the proposed RPC before it is approved and applied.
  for (const f of ["src/components/home-game-list.tsx", "src/components/nfl-today-chip.tsx"])
    assert.doesNotMatch(readFileSync(f, "utf8").replace(/\/\*\*[\s\S]*?\*\//g, ""), /rpc\(\s*["']member_nfl_today_context/);
});

test("TODAY: same player, different market never inherits a caution or hold", () => {
  const x = todayAssessments([receptions, yards], [context(receptions, true), context(yards)], now);
  assert.equal(x.get(receptions.leg_key)?.status, "CAUTION");
  assert.equal(x.get(yards.leg_key)?.status, "UNVERIFIED");
  // A refresh that drops the cautioned row replaces it; nothing is retained.
  assert.equal(todayAssessments([receptions, yards], [context(yards)], now).get(receptions.leg_key)?.status, "UNVERIFIED");
});

test("TODAY: a row whose identity can't be bound still gets an unverified chip, with the gap named", () => {
  const priceMismatch = { ...rushing, odds: -150 };
  const noRelease = { ...yards, release_id: null };
  const x = todayAssessments([priceMismatch, noRelease], [context(rushing, true)], now);
  for (const r of [priceMismatch, noRelease]) {
    const a = x.get(r.leg_key)!;
    assert.equal(a.status, "UNVERIFIED");
    assert.ok(a.gaps.some((g) => /identity/i.test(g)));
  }
});

test("TODAY: no assessment carries a percent, an approval or permission to act", () => {
  const x = todayAssessments([receptions], [context(receptions, true)], now).get(receptions.leg_key)!;
  const text = JSON.stringify(x);
  assert.doesNotMatch(text, /%|approved|oddsmaker|canCopy|probability/i);
});

test("TODAY: with no member read, the row says nothing is checked rather than implying a mismatch", () => {
  const a = todayAssessments([receptions], null, now).get(receptions.leg_key)!;
  assert.equal(a.reason, "No verified matchup context for this exact line yet.");
  assert.doesNotMatch(a.gaps.join(" "), /does not match/);
});

test("TODAY: an invalid quote receipt cannot retain a caution on the displayed row", () => {
  const valid = context(receptions, true);
  assert.equal(todayAssessments([receptions], [valid], now).get(receptions.leg_key)?.status, "CAUTION");
  for (const quoteReceipt of [
    { ...valid.quoteReceipt, matchesCurrentPrice: false },
    { ...valid.quoteReceipt, sourceRecorded: false },
    { ...valid.quoteReceipt, sourceUrl: "https://example.test/quote" },
    { ...valid.quoteReceipt, sourceUrl: "https://www.nfl.com/synthetic-fixture/quote?api_key=secret" },
    { ...valid.quoteReceipt, sourceUrl: "https://github.com/private/SYNTHETIC_SECRET" },
  ]) {
    const x = todayAssessments([receptions], [{ ...valid, quoteReceipt }], now);
    assert.equal(x.get(receptions.leg_key)?.status, "UNVERIFIED");
    assert.doesNotMatch(JSON.stringify(x.get(receptions.leg_key)), /https:|SYNTHETIC_SECRET/);
  }
});

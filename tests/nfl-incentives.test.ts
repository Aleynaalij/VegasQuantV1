import assert from "node:assert/strict";
import test from "node:test";
import { nflIncentiveCard, nflContractSeason } from "../src/lib/nfl-incentives";
const now = Date.parse("2026-12-12T20:00Z");
const ago = (days: number) => new Date(now - days * 86400000).toISOString();
const report = {
  stance: "supports",
  contract_sources: {
    url: "https://example.com/team",
    kind: "team_announcement",
    publisher: "Team",
  },
};
const snapshot = {
  as_of: ago(2),
  stat_value: 923,
  games_remaining: 3,
  stat_source: "nflverse",
  computed: {
    season: 2026,
    team: "KC",
    category: "receiving_yards",
    measure: "total",
    threshold: 1000,
    through_week: 14,
  },
};
const term = {
  id: "sample",
  season: 2026,
  published: true,
  verification_status: "primary_verified",
  incentive_status: "active",
  last_verified_at: ago(3),
  category: "receiving_yards",
  measure: "total",
  threshold: 1000,
  payout_usd: null,
  tier: 1,
  team_dependent: true,
  conditions: [{ text: "Playoff qualification required" }],
  contracts: {
    status: "active",
    team: "KC",
    effective_from: "2026-03-01",
    effective_to: "2027-03-01",
    contract_players: { league: "nfl", display_name: "Sample receiver" },
  },
  contract_incentive_sources: [report],
  contract_incentive_progress: [snapshot],
};
const card = (overrides: object) =>
  nflIncentiveCard({ ...term, ...overrides }, now);
test("cited term keeps undisclosed amount and conditions, calculates from current stat", () => {
  const c = card({});
  assert.ok(c);
  assert.equal(c.payout, null);
  assert.equal(c.progress?.remaining, 77);
  assert.equal(c.progress?.pace, 77 / 3);
  assert.equal(c.progress?.percent, 92.3);
  assert.deepEqual(c.conditions, term.conditions);
  assert.equal(nflContractSeason(Date.parse("2027-01-07")), 2026);
});
test("admin-visible drafts, stale evidence, invalid sources and expired contracts never become cards", () => {
  for (const invalid of [
    { published: false },
    { season: 2025 },
    { verification_status: "single_source" },
    { incentive_status: "voided" },
    { measure: "per_game" },
    { last_verified_at: ago(30) },
    { last_verified_at: ago(-1) },
    { contracts: { ...term.contracts, status: "terminated" } },
    { contracts: { ...term.contracts, effective_to: "2026-12-11" } },
    { contract_incentive_sources: [] },
    {
      contract_incentive_sources: [
        {
          ...report,
          contract_sources: {
            ...report.contract_sources,
            url: "javascript:alert(1)",
          },
        },
      ],
    },
    {
      verification_status: "corroborated",
      contract_incentive_sources: [report, report],
    },
  ])
    assert.equal(card(invalid), null);
});
test("missing, stale, mismatched and future snapshots stay unknown with no fallback", () => {
  assert.equal(card({ contract_incentive_progress: [] })?.progress, null);
  for (const bad of [
    { stat_value: null },
    { as_of: ago(8) },
    { as_of: ago(-1) },
    { computed: { ...snapshot.computed, team: "LA" } },
    { stat_source: "manual_admin" },
  ])
    assert.equal(
      card({ contract_incentive_progress: [{ ...snapshot, ...bad }, snapshot] })
        ?.progress,
      null,
    );
});
test("crossing a stat threshold never invents an award or divides by zero", () => {
  const c = card({
    contract_incentive_progress: [
      { ...snapshot, stat_value: 1100, games_remaining: 0 },
    ],
  });
  assert.equal(c?.progress?.percent, 100);
  assert.equal(c?.progress?.pace, null);
  assert.equal(c?.progress?.remaining, 0);
  assert.equal(c?.teamDependent, true);
});

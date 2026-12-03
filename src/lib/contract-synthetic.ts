/**
 * SYNTHETIC demonstration data for Contract Intelligence: invented players, invented contracts and
 * example.com sources. Used by the admin preview and the tests until the registry holds verified
 * records. Never shown as real, and never written to the database.
 */
import type { GameLine, Incentive, Progress } from "./contract-intelligence";

const lines = (vals: number[], start = "2026-09-10"): GameLine[] =>
  vals.map((value, i) => ({ date: new Date(Date.parse(start) + i * 7 * 86400000).toISOString().slice(0, 10), value }));

const src = (publisher: string, kind = "journalist") => ({
  url: `https://example.com/synthetic/${publisher.toLowerCase().replace(/\W+/g, "-")}`,
  publisher,
  kind,
  publishedAt: "2026-03-20T15:00:00Z",
  stance: "supports" as const,
});

const verifiedAt = "2026-12-01T12:00:00Z";

export type SyntheticRow = { incentive: Incentive; progress: Progress; propLine?: number; matchup?: string };

export const SYNTHETIC_AS_OF = "2026-12-03T12:00:00Z";

export const SYNTHETIC_ROWS: SyntheticRow[] = [
  {
    // The CEO directive's example: 957 of 1,000 with two games left.
    incentive: {
      id: "syn-wr-a", league: "nfl", player: "Synthetic Receiver A", team: "DAL", season: 2026,
      category: "receiving_yards", measure: "total", threshold: 1000, payoutUsd: 750000,
      conditions: [], teamDependent: false, verification: "primary_verified", status: "active",
      lastVerifiedAt: verifiedAt, sources: [src("Synthetic Team", "team_announcement"), src("Synthetic Wire")],
    },
    progress: { asOf: SYNTHETIC_AS_OF, games: lines([62, 88, 41, 105, 77, 54, 93, 38, 71, 66, 49, 84, 59, 70]), gamesRemaining: 2 },
    propLine: 39.5,
    matchup: "vs Synthetic City (Week 17)",
  },
  {
    incentive: {
      id: "syn-wr-b", league: "nfl", player: "Synthetic Receiver B", team: "NYG", season: 2026,
      category: "receiving_yards", measure: "total", threshold: 1000, payoutUsd: 500000,
      conditions: [], teamDependent: false, verification: "corroborated", status: "active",
      lastVerifiedAt: verifiedAt, sources: [src("Synthetic Wire"), src("Second Desk")],
    },
    progress: { asOf: SYNTHETIC_AS_OF, games: lines([71, 85, 90, 62, 78, 77, 60, 83, 69, 75, 61, 74, 47]), gamesRemaining: 3 },
    propLine: 58.5,
    matchup: "at Synthetic Bay (Week 16)",
  },
  {
    incentive: {
      id: "syn-edge", league: "nfl", player: "Synthetic Edge Rusher", team: "PIT", season: 2026,
      category: "sacks", measure: "total", threshold: 10, payoutUsd: 1000000,
      conditions: [{ kind: "team", text: "Team makes the playoffs" }], teamDependent: true,
      verification: "primary_verified", status: "active", lastVerifiedAt: verifiedAt,
      sources: [src("Synthetic Team", "team_announcement")],
    },
    progress: { asOf: SYNTHETIC_AS_OF, games: lines([1, 0, 2, 0.5, 0, 1, 1.5, 0, 1, 0, 0.5, 0, 0]), gamesRemaining: 4 },
    matchup: "vs Synthetic Harbor (Week 15)",
  },
  {
    incentive: {
      id: "syn-qb", league: "nfl", player: "Synthetic Quarterback", team: "MIA", season: 2026,
      category: "passing_yards", measure: "total", threshold: 4500, payoutUsd: null,
      conditions: [], teamDependent: false, verification: "single_source", status: "active",
      lastVerifiedAt: null, sources: [src("Synthetic Wire")],
    },
    progress: { asOf: SYNTHETIC_AS_OF, games: lines([281, 245, 310, 198, 266, 302, 233, 275, 251, 289, 240, 262, 270]), gamesRemaining: 4 },
  },
  {
    incentive: {
      id: "syn-rb", league: "nfl", player: "Synthetic Running Back", team: "CAR", season: 2026,
      category: "rushing_yards", measure: "total", threshold: 1200, payoutUsd: 250000,
      conditions: [], teamDependent: false, verification: "corroborated", status: "active",
      lastVerifiedAt: verifiedAt, sources: [src("Synthetic Wire"), src("Second Desk")],
    },
    progress: { asOf: SYNTHETIC_AS_OF, games: lines([88, 112, 64, 95, 130, 71, 102, 85, 119, 77, 93, 108, 81]), gamesRemaining: 4 },
  },
  {
    incentive: {
      id: "syn-nba", league: "nba", player: "Synthetic Guard", team: "PHI", season: 2026,
      category: "games_played", measure: "total", threshold: 65, payoutUsd: null,
      conditions: [{ kind: "eligibility", text: "Counts games of 20+ minutes (league award eligibility rule)" }],
      teamDependent: false, verification: "corroborated", status: "active",
      lastVerifiedAt: verifiedAt, sources: [src("Synthetic Wire"), src("Second Desk")],
    },
    progress: { asOf: SYNTHETIC_AS_OF, games: lines(Array(18).fill(1), "2026-10-21"), gamesRemaining: 62 },
  },
];

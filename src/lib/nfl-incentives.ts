import { baselineFor } from "./nfl-counter";
import { z } from "zod";
import { categoryLabel } from "./contract-intelligence";

const day = 86400000;
const total = z.number().nonnegative();
const report = z.object({
  stance: z.literal("supports"),
  contract_sources: z.object({
    url: z.string().url().startsWith("https://"),
    publisher: z.string().trim().min(2),
    kind: z.string(),
  }),
});
const term = z.object({
  id: z.string().min(1),
  season: z.number().int(),
  published: z.literal(true),
  verification_status: z.enum(["primary_verified", "corroborated"]),
  incentive_status: z.literal("active"),
  last_verified_at: z.string(),
  category: z.enum([
    "passing_yards",
    "passing_tds",
    "rushing_yards",
    "rushing_tds",
    "receiving_yards",
    "receiving_tds",
    "receptions",
    "sacks",
    "interceptions",
    "tackles",
  ]),
  measure: z.literal("total"),
  threshold: total.positive(),
  payout_usd: total.nullable(),
  tier: z.number().int().positive(),
  team_dependent: z.boolean(),
  conditions: z.array(z.object({ text: z.string().trim().min(1) })),
  contracts: z.object({
    status: z.literal("active"),
    team: z.string().min(2),
    effective_from: z.string(),
    effective_to: z.string(),
    contract_players: z.object({
      league: z.literal("nfl"),
      league_player_id: z.string().optional(),
      espn_id: z.string().nullable().optional(),
      display_name: z.string().trim().min(1),
    }),
  }),
  contract_incentive_sources: z.array(report).nonempty(),
  contract_incentive_progress: z.array(z.unknown()),
});
const snapshot = z.object({
  as_of: z.string(),
  stat_value: total,
  games_remaining: total.int().max(17),
  stat_source: z.literal("nflverse"),
  computed: z.object({
    season: z.number(),
    team: z.string(),
    category: z.string(),
    measure: z.literal("total"),
    threshold: z.number(),
    through_week: z.number().int().min(1).max(18),
  }),
});

export function nflContractSeason(now: number) {
  const d = new Date(now);
  return d.getUTCFullYear() - (d.getUTCMonth() < 2 ? 1 : 0);
}

// RLS is authoritative. Recheck publication rules because admins can read drafts too.
export function nflIncentiveCard(raw: unknown, now: number) {
  const parsed = term.safeParse(raw);
  if (!parsed.success) return null;
  const i = parsed.data,
    c = i.contracts;
  const verified = Date.parse(i.last_verified_at);
  const today = new Date(now).toISOString().slice(0, 10);
  if (
    i.season !== nflContractSeason(now) ||
    !(verified <= now && verified > now - 30 * day) ||
    !(c.effective_from <= today && today <= c.effective_to)
  )
    return null;
  const sources = i.contract_incentive_sources.map((l) => l.contract_sources);
  if (
    i.verification_status === "primary_verified"
      ? !sources.some((s) =>
          [
            "league_publication",
            "team_announcement",
            "public_contract",
          ].includes(s.kind),
        )
      : new Set(sources.map((s) => s.publisher.toLowerCase())).size < 2 ||
        new Set(sources.map((s) => s.url)).size < 2
  )
    return null;

  // The query orders and limits the embedded relation. Never fall back to an older value.
  const latest = snapshot.safeParse(i.contract_incentive_progress[0]).data;
  const progress = () => {
    if (!latest) return null;
    const m = latest.computed,
      time = Date.parse(latest.as_of);
    if (
      !(time <= now && time > now - 8 * day) ||
      m.season !== i.season ||
      m.team !== c.team ||
      m.category !== i.category ||
      m.threshold !== i.threshold
    )
      return null;
    const left = latest.games_remaining;
    const remaining = Math.max(0, i.threshold - latest.stat_value);
    return {
      time,
      week: m.through_week,
      current: latest.stat_value,
      remaining,
      left,
      percent: Math.min(100, (100 * latest.stat_value) / i.threshold),
      pace: left > 0 && remaining > 0 ? remaining / left : null,
    };
  };
  return {
    id: i.id,
    player: c.contract_players.display_name,
    athlete: c.contract_players.espn_id,
    stat: i.category,
    team: c.team,
    season: i.season,
    category: categoryLabel(i.category).label,
    threshold: i.threshold,
    payout: i.payout_usd,
    tier: i.tier,
    conditions: i.conditions,
    teamDependent: i.team_dependent,
    sources,
    verified,
    progress: progress(),
    baseline: baselineFor(i, i.contract_incentive_progress[0], now),
  };
}

import { nflTeamCode } from "./nfl-teams";
import { z } from "zod";
import {
  derived,
  markets,
  providerId,
  tables,
  type CreditBox,
} from "./nfl-credit";

const count = z.number().int().nonnegative();
const official = z
  .string()
  .url()
  .regex(
    /^https:\/\/(?:www\.)?nfl\.com\/[^/]|^https:\/\/static\.nfl\.com\/[^/]/,
  );
const meta = z.object({
  kind: z.literal("nfl-counter-v1"),
  season: count,
  team: z.string(),
  gsis: z.string().regex(/^\d{2}-\d{7}$/),
  athlete: providerId,
  game: z.string().uuid(),
  slug: z.string().regex(/^[a-z0-9-]+$/),
  baselineAt: z.string().datetime({ offset: true }),
  event: providerId,
  kickoff: z.string().datetime({ offset: true }),
  week: count.min(1).max(18),
  metric: z.enum([
    "receptions",
    "receivingYards",
    "receivingTouchdowns",
    "soloTackles",
    "totalTackles",
  ]),
  threshold: count.positive(),
  tier: count.positive(),
  throughWeek: count.max(17),
  source: official,
  compensation: z.enum(["bonus", "salary escalator"]),
  basis: z.enum(["total tier", "incremental"]),
  amount: count.nullable(),
  qualifier: z.string().trim().min(1),
  availability: z
    .object({
      status: z.enum(["inactive", "injured"]),
      source: official,
      at: z.string().datetime({ offset: true }),
    })
    .optional(),
  final: z
    .object({
      gamebook: official,
      credit: z.number().int(),
      baseline: count,
    })
    .optional(),
});
const reviewed = z.object({
  stat_source: z.literal("manual_admin"),
  as_of: z.string().datetime({ offset: true }),
  stat_value: count,
  computed: meta,
});
type Term = {
  season: number;
  category: string;
  threshold: number;
  tier: number;
  payout_usd: number | null;
  contracts: {
    team: string;
    contract_players: { league_player_id?: string; espn_id?: string | null };
  };
};
export function baselineFor(i: Term, raw: unknown, now: number) {
  const row = reviewed.safeParse(raw).data;
  if (!row) return null;
  const m = row.computed,
    player = i.contracts.contract_players,
    start = Date.parse(m.kickoff),
    at = Date.parse(row.as_of);
  if (
    m.season !== i.season ||
    m.team !== i.contracts.team ||
    m.gsis !== player.league_player_id ||
    m.athlete !== player.espn_id ||
    markets[m.metric] !== i.category ||
    m.threshold !== i.threshold ||
    m.tier !== i.tier ||
    m.amount !== i.payout_usd ||
    m.throughWeek !== m.week - 1 ||
    at > now ||
    now - at >= 8 * 86400000 ||
    (m.availability && Date.parse(m.availability.at) > at)
  )
    return null;
  const before = Date.parse(m.baselineAt);
  if (
    before > at ||
    before >= start ||
    start - before > 8 * 86400000 ||
    new Date(start).getUTCFullYear() -
      (new Date(start).getUTCMonth() < 2 ? 1 : 0) !==
      i.season
  )
    return null;
  if (
    m.final &&
    (at <= start ||
      m.final.baseline + m.final.credit !== row.stat_value ||
      (m.final.credit < 0 && m.metric !== "receivingYards"))
  )
    return null;
  return {
    ...m,
    start,
    at,
    before,
    value: m.final?.baseline ?? row.stat_value,
  };
}
export type Baseline = NonNullable<ReturnType<typeof baselineFor>>;
export type ReportedBaseline = Pick<
  Baseline,
  | "team"
  | "season"
  | "threshold"
  | "value"
  | "source"
  | "athlete"
  | "week"
  | "throughWeek"
  | "at"
  | "before"
  | "event"
  | "game"
  | "slug"
  | "start"
> & {
  kind: "reported";
  metric: Exclude<keyof typeof markets, "soloTackles" | "totalTackles">;
  final?: never;
  availability?: never;
};
export type CounterInput = Baseline | ReportedBaseline;
export type Room = { id: string; start: string; away: string; home: string };
export function belongs(
  b: Pick<CounterInput, "game" | "start" | "team">,
  r: Room,
) {
  return (
    b.game === r.id &&
    Date.parse(r.start) === b.start &&
    [r.away, r.home].some(
      (team) => team === b.team || nflTeamCode(team)?.toUpperCase() === b.team,
    )
  );
}

export type Reading = {
  key: string;
  credit: number;
  observed: number;
  phase: CreditBox["phase"];
};
export function counter(
  b: CounterInput,
  box: CreditBox | undefined,
  prior: Reading | undefined,
  now: number,
  delayed = false,
) {
  const key = [
    b.game,
    b.event,
    b.season,
    b.start,
    b.team,
    b.kind === "reported" ? "reported" : b.gsis,
    b.athlete,
    b.metric,
  ].join("/");
  let last = prior?.key === key ? prior : undefined;
  let fresh = false;
  if (
    !b.final &&
    b.availability?.status !== "inactive" &&
    box &&
    box.season === b.season &&
    box.event === b.event &&
    box.start === b.start &&
    box.teams.includes(b.team) &&
    box.observed >= b.start &&
    box.observed <= now &&
    (!last || box.observed >= last.observed) &&
    !(last?.phase === "post" && box.phase === "in")
  ) {
    const entries = box.credits.filter((c) => c.player === b.athlete);
    // Each part must come from at most one table row. A derived stat counts
    // once any part is listed: ESPN omits a player from a table with no stats.
    const parts = (derived[b.metric] ?? [b.metric]).map((m) =>
      entries.filter((c) => c.stats[m] !== undefined).map((c) => c.stats[m]!),
    );
    // A listed row with an unreadable part, or no readable stat at all, makes
    // the combined value unknown instead of silently counting that part as 0.
    const unreadable =
      b.metric in derived &&
      entries.some(
        (c) =>
          !Object.keys(c.stats).length ||
          derived[b.metric]!.some(
            (m) =>
              c.stats[m] === undefined &&
              tables
                .find((t) => t.includes(m))!
                .some((k) => c.stats[k] !== undefined),
          ),
      );
    const credit =
      !unreadable &&
      parts.every((v) => v.length <= 1) &&
      parts.some((v) => v.length === 1)
        ? parts.reduce((sum, v) => sum + (v[0] ?? 0), 0)
        : undefined;
    if (
      entries.every((c) => c.team === b.team) &&
      credit !== undefined &&
      (last?.observed !== box.observed || last.credit === credit)
    ) {
      last = { key, credit, observed: box.observed, phase: box.phase };
      fresh = !delayed && now - box.observed < 90000;
    }
  }
  if (b.final || b.availability?.status === "inactive") last = undefined;
  const credit = b.final?.credit ?? last?.credit ?? null;
  const current = credit === null ? null : b.value + credit;
  return {
    last,
    credit,
    current,
    remaining: current === null ? null : Math.max(0, b.threshold - current),
    stale: !!last && !fresh,
  };
}

import { z } from "zod";

export const markets = {
  receptions: "receptions",
  receivingYards: "receiving_yards",
  receivingTouchdowns: "receiving_tds",
  soloTackles: "tackles",
  totalTackles: "tackles",
} as const;
export type Metric = keyof typeof markets;
export const providerId = z.string().regex(/^[1-9]\d{0,14}$/);
const team = z.object({
  id: providerId,
  abbreviation: z.string().regex(/^[A-Z]{2,3}$/),
});
const header = z.object({
  id: providerId,
  season: z.object({ year: z.number().int(), type: z.literal(2) }),
  competitions: z.tuple([
    z.object({
      id: providerId,
      date: z.string(),
      competitors: z.array(z.object({ team })).length(2),
      status: z.object({ type: z.object({ state: z.enum(["in", "post"]) }) }),
    }),
  ]),
});
const boxes = z.array(
  z.object({
    team,
    statistics: z.array(
      z.object({
        name: z.string(),
        keys: z.array(z.string()),
        athletes: z.array(z.unknown()),
      }),
    ),
  }),
);
const row = z.object({
  athlete: z.object({ id: providerId }),
  didNotPlay: z.literal(false),
  stats: z.array(z.unknown()),
});
type Credit = {
  team: string;
  player: string;
  stats: Partial<Record<Metric, number>>;
};

// Keep public box totals separate from member-only registry data. A missing
// or ambiguous athlete/column is unknown, even if a play mentions the player.
export function parseCredits(raw: unknown, event: string, observed: number) {
  const input = z
    .object({ header, boxscore: z.object({ players: boxes }) })
    .safeParse(raw).data;
  if (!input || !Number.isFinite(observed)) return;
  const comp = input.header.competitions[0],
    start = Date.parse(comp.date);
  if (event !== input.header.id || event !== comp.id || !(start <= observed))
    return;
  const teams = comp.competitors.map((c) => c.team);
  if (
    teams[0].id === teams[1].id ||
    teams[0].abbreviation === teams[1].abbreviation
  )
    return;
  const credits: Credit[] = [];
  for (const box of input.boxscore.players) {
    if (
      !teams.some(
        (t) => t.id === box.team.id && t.abbreviation === box.team.abbreviation,
      )
    )
      return;
    for (const g of box.statistics) {
      const keys: Metric[] =
        g.name === "receiving"
          ? ["receptions", "receivingYards", "receivingTouchdowns"]
          : g.name === "defensive"
            ? ["soloTackles", "totalTackles"]
            : [];
      if (!keys.length) continue;
      if (new Set(g.keys).size !== g.keys.length) return;
      for (const entry of g.athletes) {
        const a = row.safeParse(entry).data;
        if (!a || a.stats.length !== g.keys.length) continue;
        const stats: Credit["stats"] = {};
        for (const k of keys) {
          const value = a.stats[g.keys.indexOf(k)];
          if (
            typeof value === "string" &&
            (k === "receivingYards" ? /^-?\d{1,4}$/ : /^\d{1,3}$/).test(value)
          )
            stats[k] = Number(value);
        }
        credits.push({
          team: box.team.abbreviation,
          player: a.athlete.id,
          stats,
        });
      }
    }
  }
  return {
    event,
    start,
    observed,
    season: input.header.season.year,
    phase: comp.status.type.state,
    teams: teams.map((t) => t.abbreviation),
    credits,
  };
}
export type CreditBox = NonNullable<ReturnType<typeof parseCredits>>;

import { z } from "zod";

export const markets = {
  rushingTouchdowns: "rushing_tds",
  rushingYards: "rushing_yards",
  passingTouchdowns: "passing_tds",
  passingYards: "passing_yards",
  sacks: "sacks",
  receptions: "receptions",
  receivingYards: "receiving_yards",
  receivingTouchdowns: "receiving_tds",
  soloTackles: "tackles",
  totalTackles: "tackles",
  scrimmageYards: "scrimmage_yards",
  totalTouchdowns: "total_tds",
} as const;
export type Metric = keyof typeof markets;
// Contract stats that ESPN splits across the rushing and receiving tables.
// The box never carries them directly; the counter sums their parts.
export const derived: Partial<Record<Metric, Metric[]>> = {
  scrimmageYards: ["rushingYards", "receivingYards"],
  totalTouchdowns: ["rushingTouchdowns", "receivingTouchdowns"],
};
// The box table each derived part is read from. A row that carries a sibling
// but not the part had an unreadable value, which is unknown, never zero.
export const tables: Metric[][] = [
  ["rushingYards", "rushingTouchdowns"],
  ["receptions", "receivingYards", "receivingTouchdowns"],
];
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
        labels: z.unknown().optional(),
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
        g.name === "passing"
          ? ["passingYards", "passingTouchdowns"]
          : g.name === "rushing"
            ? ["rushingYards", "rushingTouchdowns"]
            : g.name === "receiving"
              ? ["receptions", "receivingYards", "receivingTouchdowns"]
              : g.name === "defensive"
                ? ["soloTackles", "totalTackles"]
                : [];
      if (!keys.length) continue;
      if (new Set(g.keys).size !== g.keys.length) return;
      // The recorded NFL passing table omits adjusted QBR in the rows
      // and labels but retains that key. Only accept this exact alternate shape.
      const compactPass =
        g.name === "passing" &&
        JSON.stringify(g.keys) ===
          JSON.stringify([
            "completions/passingAttempts",
            "passingYards",
            "yardsPerPassAttempt",
            "passingTouchdowns",
            "interceptions",
            "sacks-sackYardsLost",
            "adjQBR",
            "QBRating",
          ]) &&
        JSON.stringify(g.labels) ===
          JSON.stringify(["C/ATT", "YDS", "AVG", "TD", "INT", "SACKS", "RTG"]);
      for (const entry of g.athletes) {
        const a = row.safeParse(entry).data;
        if (!a || a.stats.length !== (compactPass ? 7 : g.keys.length))
          continue;
        const stats: Credit["stats"] = {};
        for (const k of keys) {
          const value = a.stats[g.keys.indexOf(k)];
          if (
            typeof value === "string" &&
            (k.endsWith("Yards") ? /^-?\d{1,4}$/ : /^\d{1,3}$/).test(value)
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

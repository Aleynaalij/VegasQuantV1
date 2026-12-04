import { z } from "zod";

export const soccerCompetitions = [
  ["soccer_epl", "EPL"], ["soccer_fa_cup", "FA Cup"], ["soccer_spain_la_liga", "La Liga"],
  ["soccer_france_ligue_one", "Ligue 1"], ["soccer_italy_serie_a", "Serie A"],
  ["soccer_italy_coppa_italia", "Coppa Italia"], ["soccer_germany_bundesliga", "Bundesliga"],
  ["soccer_uefa_champs_league", "UEFA Champions League"], ["soccer_uefa_europa_league", "UEFA Europa League"],
  ["soccer_portugal_primeira_liga", "Liga Portugal"], ["soccer_turkey_super_league", "Süper Lig"],
  ["soccer_netherlands_eredivisie", "Eredivisie"], ["soccer_saudi_arabia_pro_league", "Saudi Pro League"],
  ["soccer_spl", "Scottish Premiership"], ["soccer_brazil_campeonato", "Brasileirão Série A"],
] as const;

const competitionKeys = new Set<string>(soccerCompetitions.map(([key]) => key));
const time = z.string().datetime({ offset: true });
const https = z.string().url().refine(value => value.startsWith("https://"));
const count = z.number().int().nonnegative();
const result = z.object({
  id: z.string().min(1),
  kickoff: time,
  regulation: z.object({ scored: count, conceded: count }).nullable(),
});
const player = z.object({
  id: z.string().min(1), name: z.string().min(1), goals: count,
  sampleSize: count.positive(), shotsOnTarget: count.nullable(),
  photo: z.object({ url: https, attribution: z.string().min(1) }).nullable(),
});
const team = z.object({
  name: z.string().min(1),
  results: z.array(result),
  topScorer: player.nullable(),
});
const quote = z.object({
  book: z.string().min(1), observedAt: time,
  market: z.enum(["totals", "alternate_totals", "alternate_totals_corners", "alternate_totals_cards", "player_shots_on_target"]),
  period: z.literal("regulation"),
  cardUnit: z.enum(["count", "booking_points"]).optional(),
  outcomes: z.array(z.object({ name: z.string(), description: z.string().optional(), point: z.number().optional(), price: z.number() })),
});
const snapshot = z.object({
  matches: z.array(z.object({
    id: z.string().min(1),
    competition: z.string().refine(key => competitionKeys.has(key)),
    kickoff: time,
    source: https,
    home: team,
    away: team,
    quotes: z.array(quote),
  })),
});

export function parseSoccerSnapshot(raw: string | undefined) {
  if (!raw) return null;
  try {
    const checked = snapshot.safeParse(JSON.parse(raw));
    if (!checked.success) return null;
    const ids = checked.data.matches.map(match => match.id);
    return new Set(ids).size === ids.length ? checked.data : null;
  } catch {
    return null;
  }
}

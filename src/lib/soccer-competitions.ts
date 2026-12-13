import type { SportGame } from "./sport-contract";

export const competitions = [
  ["eng.1", "Premier League"],
  ["esp.1", "LaLiga"],
  ["fra.1", "Ligue 1"],
  ["ita.1", "Serie A"],
  ["ger.1", "Bundesliga"],
  ["uefa.champions", "UEFA Champions League"],
  ["por.1", "Liga Portugal"],
  ["ned.1", "Eredivisie"],
  ["eng.fa", "FA Cup"],
  ["ita.coppa_italia", "Coppa Italia"],
  ["uefa.europa", "UEFA Europa League"],
  ["tur.1", "Süper Lig"],
  ["ksa.1", "Saudi Pro League"],
  ["sco.1", "Scottish Premiership"],
  ["bra.1", "Brasileirão Série A"],
] as const;

export type Competition = (typeof competitions)[number][0];

/**
 * What each league's desk carries (audit, Dec 13). Only the Premier League has sportsbook prices,
 * goal-scorer props and forecasts; every other competition is ESPN fixtures, scores and results.
 */
export function soccerCapabilities(league: Competition) {
  return league === "eng.1"
    ? {
        has: [
          "Fixtures",
          "Live scores",
          "Sportsbook prices",
          "Goal-scorer props",
          "Forecasts",
        ],
        lacks: [] as string[],
      }
    : {
        has: ["Fixtures", "Live scores", "Results"],
        lacks: ["sportsbook prices", "props", "forecasts"],
      };
}
export type Board = {
  league: Competition;
  days: string[];
  missing: string[];
  games: (SportGame & { detail?: string })[];
};
export const easternDay = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/New_York",
});

export function weekDays(now: number, week: number) {
  const first = Date.parse(easternDay.format(now));
  return Array.from({ length: 7 }, (_, i) =>
    new Date(first + (week * 7 + i) * 86400000).toISOString().slice(0, 10),
  );
}

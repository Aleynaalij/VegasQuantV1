/** Supported full-match markets. Booking points have a different settlement contract. */
export const soccerTotalMarkets = {
  totals: "Match goals",
  alternate_totals: "Match goals",
  alternate_totals_corners: "Match corners",
  alternate_totals_cards: "Match cards",
  player_shots_on_target: "Player shots on target",
} as const;

type Outcome = {
  name: string;
  description?: string;
  point?: number;
  price: number;
};

export function soccerTotalQuotes(market: string, outcomes: Outcome[], cardUnit?: "count" | "booking_points") {
  if (!Object.hasOwn(soccerTotalMarkets, market)) return [];
  if (market === "alternate_totals_cards" && cardUnit !== "count") return [];
  const key = market as keyof typeof soccerTotalMarkets;
  const lines = new Map<string, { player: string | null; line: number; over: number[]; under: number[] }>();
  for (const { name, description, point, price } of outcomes) {
    if (name !== "Over" && name !== "Under") continue;
    if (point === undefined || !Number.isFinite(point) || point <= 0 ||
        !Number.isInteger(point * 2) || !Number.isSafeInteger(price) || Math.abs(price) < 100) continue;
    const player = description?.trim() || null;
    if ((key === "player_shots_on_target") !== Boolean(player)) continue;
    const identity = JSON.stringify([player, point]);
    const row = lines.get(identity) ?? { player, line: point, over: [], under: [] };
    row[name === "Over" ? "over" : "under"].push(price);
    lines.set(identity, row);
  }
  return [...lines.values()].flatMap(({ player, line, over, under }) =>
    over.length === 1 && under.length === 1
      ? [{ market: key, label: soccerTotalMarkets[key], player, line, over: over[0], under: under[0] }]
      : [],
  );
}

/** Input contains final regulation scores only. Pass null when regulation is unverified. */
type MatchResult = {
  id: string;
  kickoff: string;
  regulation: { scored: number; conceded: number } | null;
};

export function soccerRecentForm(results: MatchResult[], before: string) {
  const cutoff = Date.parse(before);
  const seen = new Set<string>();
  const lastFive = results
    .filter(({ kickoff, regulation }) =>
      Date.parse(kickoff) < cutoff && regulation !== null &&
      [regulation.scored, regulation.conceded].every(n => Number.isSafeInteger(n) && n >= 0),
    )
    .sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff))
    .filter(({ id }) => {
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .slice(0, 5)
    .flatMap(({ id, regulation }) => regulation ? [{ id, ...regulation }] : []);
  const sampleSize = lastFive.length;
  if (!sampleSize) return null;
  const totals = lastFive.map(({ scored, conceded }) => scored + conceded);
  return {
    lastFive,
    sampleSize,
    goalsPerMatch: totals.reduce((sum, goals) => sum + goals, 0) / sampleSize,
    goalsConcededPerMatch: lastFive.reduce((sum, match) => sum + match.conceded, 0) / sampleSize,
    over15: totals.filter(goals => goals >= 2).length / sampleSize,
    over25: totals.filter(goals => goals >= 3).length / sampleSize,
  };
}

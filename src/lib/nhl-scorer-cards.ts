/**
 * Player cards for the NHL goal scorer rail: one card per skater FanDuel still offered at its last
 * pull for his game, shortest price first. A price inside its freshness window is "current"; an
 * older one from that same latest pull is shown as "recorded" with its time, never as current
 * (the same rule as the NBA rail's last recorded lines). A price FanDuel withdrew is never shown.
 */
import { scorerQuoteDeadline, type ScorerRead } from "./nhl-scorers";

export type ScorerCard = {
  read: ScorerRead;
  /** Until when the price is current; null when it is only the last recorded price. */
  currentUntil: number | null;
};

export function scorerCards(
  rows: ScorerRead[] | null,
  now: number,
  failed: boolean,
  limit = 12,
): ScorerCard[] {
  if (failed || !rows) return [];
  const seen = new Set<string>();
  return rows
    .filter(
      (r) => r.in_latest_snapshot === true && Date.parse(r.start_time) > now,
    )
    .map((read) => ({ read, currentUntil: scorerQuoteDeadline(read, now) }))
    .sort(
      (a, b) =>
        Number(b.currentUntil !== null) - Number(a.currentUntil !== null) ||
        a.read.odds - b.read.odds ||
        a.read.start_time.localeCompare(b.read.start_time) ||
        a.read.player.localeCompare(b.read.player),
    )
    .filter((c) => {
      const k = `${c.read.game_id}:${c.read.player}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, limit);
}

/** "Scored in 9 of 22" from his recorded games for tonight's team; null with none recorded. */
export function scoredLine(r: ScorerRead) {
  return r.gp ? `Scored in ${r.scored ?? 0} of ${r.gp}` : null;
}

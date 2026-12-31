import type { SportGame } from "./sport-contract";
import { isDoneStatus, isLiveStatus } from "./desk-stats";
import { sameGame, type LiveGame } from "./live-scores";

export type DeskPhase = { text: string; live: boolean; finished: boolean };

/**
 * What an NHL desk game shows: the live feed when it carries the game, else the stored slate.
 *
 * The slate is rewritten every 15 minutes, so its in-progress score can be that old (Dec 31: the
 * desk read "Live 2 – 2" while the Capitals led 5 – 2). The /api/live feed only returns
 * in-progress games whose ESPN receipt is under two minutes old, so its score and clock are shown
 * as live. Without it, an in-progress game says "Live" with no score rather than an old one.
 * Final scores do not change, so a stored final keeps its score.
 */
export function nhlDeskPhase(
  g: SportGame,
  feed: readonly LiveGame[] | null,
  startLabel: (iso: string) => string,
): DeskPhase {
  const fed = feedGame(g, feed);
  const score = (a: number | null | undefined, h: number | null | undefined) =>
    a != null && h != null ? ` ${a} – ${h}` : "";
  if (fed?.state === "in") {
    const clock = fed.detail.trim();
    return { text: `Live${score(fed.away.score, fed.home.score)}${clock ? ` · ${clock}` : ""}`, live: true, finished: false };
  }
  if (fed?.state === "post") {
    const label = /final/i.test(fed.detail) ? fed.detail.trim() : "Final";
    return { text: label + score(fed.away.score, fed.home.score), live: false, finished: true };
  }
  if (g.completed || /FINAL/i.test(g.status)) {
    return { text: "Final" + score(g.away_score, g.home_score), live: false, finished: true };
  }
  if (isLiveStatus(g.status)) return { text: "Live", live: true, finished: false };
  if (isDoneStatus(g.status)) return { text: g.status.replace("STATUS_", ""), live: false, finished: true };
  return { text: g.start_time_tbd ? "Time TBD" : startLabel(g.start_time), live: false, finished: false };
}

/** The feed's copy of a slate game: by ESPN id, else the one game with the same teams and start. */
export function feedGame(g: SportGame, feed: readonly LiveGame[] | null): LiveGame | null {
  if (!feed?.length) return null;
  const byId = g.provider_id ? feed.find((f) => f.id === g.provider_id) : undefined;
  if (byId) return byId;
  const ours = { away: g.away.name, home: g.home.name, start: g.start_time };
  const matches = feed.filter((f) => sameGame(f, ours));
  return matches.length === 1 ? matches[0] : null;
}

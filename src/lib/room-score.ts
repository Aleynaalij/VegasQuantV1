import type { LiveSummary } from "./live-game";

/**
 * The one score a game room shows (audit, Dec 12: the NHL and college header showed the stored
 * score while the live panel below showed ESPN's newer one). Once the live feed has the game under
 * way or final, every part of the room reads that score; the stored score (refreshed every 15
 * minutes) is only shown before the live feed has answered. When the feed fails after a live answer,
 * the hub keeps its last summary and says "Feed delayed"; the header says the same rather than
 * labelling an old clock as live.
 */
export function roomScore(
  stored: { away: number | null; home: number | null },
  live: Pick<LiveSummary, "state" | "detail" | "away" | "home"> | null,
  delayed = false,
) {
  if (live && live.state !== "pre")
    return {
      away: live.away.score,
      home: live.home.score,
      status:
        live.state === "post"
          ? live.detail || "Final"
          : delayed
            ? "Feed delayed"
            : `Live · ${live.detail}`,
    };
  return { away: stored.away, home: stored.home, status: null };
}

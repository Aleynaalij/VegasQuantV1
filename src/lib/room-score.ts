import type { LiveSummary } from "./live-game";

/**
 * The one score a game room shows (audit, Dec 12: the NHL and college header showed the stored
 * score while the live panel below showed ESPN's newer one). Once the live feed has the game under
 * way or final, every part of the room reads that score; the stored score (refreshed every 15
 * minutes) is only shown before the live feed has answered.
 */
export function roomScore(
  stored: { away: number | null; home: number | null },
  live: Pick<LiveSummary, "state" | "detail" | "away" | "home"> | null,
) {
  if (live && live.state !== "pre")
    return {
      away: live.away.score,
      home: live.home.score,
      status:
        live.state === "post"
          ? live.detail || "Final"
          : `Live · ${live.detail}`,
    };
  return { away: stored.away, home: stored.home, status: null };
}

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

const RESULT: Record<string, string> = {
  AWAITING_FINAL: "Awaiting the final",
  CONFIRMING: "Final being confirmed",
  FINAL: "Final confirmed",
  CONFLICT: "Sources disagree; not graded",
  NO_RESULT: "No result (postponed or cancelled)",
};

/**
 * The game room's status line. A results row is opened as AWAITING_FINAL when the game starts, so
 * it must not speak over the live feed (Dec 31: a game in the 3rd period read "Awaiting the
 * final"). The live status wins over it; without the feed, a game not yet over reads from its
 * stored status. Confirmation, conflict and no-result states still come from the results row.
 */
export function roomStatus(
  result: { status: string } | null | undefined,
  liveStatus: string | null | undefined,
  stored: { status: string; completed: boolean },
) {
  if (result && result.status !== "AWAITING_FINAL" && RESULT[result.status])
    return RESULT[result.status];
  if (liveStatus) return liveStatus;
  const over = stored.completed || /FINAL/i.test(stored.status);
  if (result?.status === "AWAITING_FINAL" && over) return RESULT.AWAITING_FINAL;
  return stored.completed
    ? "Final"
    : stored.status.replace(/^STATUS_/, "").replace(/_/g, " ").toLowerCase();
}

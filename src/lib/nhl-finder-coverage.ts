type ReadState = "ready" | "pending" | "failed";
type Row = { game: { id: string }; recordedAt?: string };
/** Scope is the selected pregame slate, not the current search or page of rows. */
export function nhlFinderCoverageText(
  eligibleIds: string[],
  rows: Row[],
  reads: { scorer: ReadState; roster: ReadState },
) {
  const eligible = new Set(eligibleIds);
  if (!eligible.size) return "No upcoming games in this selection.";
  const covered = new Set(rows.filter(r => !r.recordedAt && eligible.has(r.game.id)).map(r => r.game.id)).size;
  const count = `${covered} of ${eligible.size} upcoming ${eligible.size === 1 ? "game" : "games"} with current displayed FanDuel props.`;
  const sources = [["Scorer prices", reads.scorer], ["Roster check", reads.roster]] as const;
  const failed = sources.filter(([, status]) => status === "failed").map(([name]) => name);
  const pending = sources.filter(([, status]) => status === "pending").map(([name]) => name);
  if (failed.length || pending.length) return [
    count,
    failed.length ? `${failed.join(" and ")} unavailable.` : "",
    pending.length ? `${pending.join(" and ")} pending…` : "",
    "Coverage incomplete.",
  ].filter(Boolean).join(" ");
  return count;
}

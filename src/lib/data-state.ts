/**
 * One vocabulary for what a number on a desk means (audit, Dec 13). "Priced" used to mean any
 * stored quote, fresh or not; desks now say how many games have a line at all (coverage), how
 * many of those lines are current (fresh), and when the newest one was captured.
 */
export const DATA_STATE = {
  /** A book quote captured recently enough to act on. */
  current: "Current lines",
  /** A quote is stored but older than the freshness window; shown with its capture time. */
  older: "older",
  /** Entries a member typed in; Vegas Quant did not see the sportsbook. */
  selfReported: "Self-reported",
} as const;

export type QuoteTime = { observedAt: string; stale: boolean };

export type LineCoverage = {
  /** Open games on the slate. */
  open: number;
  /** Open games with any stored line. */
  covered: number;
  /** Of those, lines inside the freshness window. */
  current: number;
  /** Newest capture time across the covered games, if any. */
  newest: string | null;
};

export function lineCoverage(
  quoteTimes: Record<string, QuoteTime>,
  openIds: string[],
): LineCoverage {
  let covered = 0,
    current = 0,
    newest: string | null = null;
  for (const id of openIds) {
    const q = quoteTimes[id];
    if (!q) continue;
    covered++;
    if (!q.stale) current++;
    if (!newest || Date.parse(q.observedAt) > Date.parse(newest))
      newest = q.observedAt;
  }
  return { open: openIds.length, covered, current, newest };
}

/** "7:42 PM ET", or "Sat 7:42 PM ET" when the capture was on another Eastern day. */
export function capturedAt(iso: string, now = Date.now()): string {
  const day = (t: number) =>
    new Date(t).toLocaleDateString("en-US", { timeZone: "America/New_York" });
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "time unknown";
  const clock = new Date(t).toLocaleTimeString("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  });
  const weekday =
    day(t) === day(now)
      ? ""
      : `${new Date(t).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "short" })} `;
  return `${weekday}${clock} ET`;
}

/** One line for a desk: coverage first, then freshness, then the newest capture time. */
export function coverageNote(
  c: LineCoverage,
  book = "FanDuel",
  now = Date.now(),
): string {
  if (!c.open) return "";
  const games = `${c.open} open game${c.open === 1 ? "" : "s"}`;
  if (!c.covered) return `No ${book} lines yet for ${games}.`;
  const older = c.covered - c.current;
  return [
    `${book} lines for ${c.covered} of ${games}`,
    older ? `: ${c.current} current, ${older} ${DATA_STATE.older}` : "",
    c.newest ? `. Newest captured ${capturedAt(c.newest, now)}.` : ".",
  ].join("");
}

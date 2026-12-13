/**
 * Every desk's tabs in the same order (audit, Dec 12): the day's games first, then the sport's own
 * tool (props, scorers, lines, schedule, fighters), then Research, Replays and Record last.
 */
const TAB_RANK: Record<string, number> = {
  games: 0,
  fixtures: 0,
  tonight: 0,
  research: 2,
  replays: 3,
  record: 4,
};
export const deskTabOrder = <T extends { id: string; overview?: boolean }>(
  tabs: T[],
): T[] =>
  tabs
    .map((t, i) => ({ t, i, r: t.overview ? -1 : (TAB_RANK[t.id] ?? 1) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(({ t }) => t);

/** True when `search` and the current URL's query differ only in their ?tab= value. */
export const sameQueryBesidesTab = (
  search: string,
  current = typeof window === "undefined" ? "" : window.location.search,
) => {
  const key = (q: string) => {
    const p = new URLSearchParams(q);
    p.delete("tab");
    p.sort();
    return p.toString();
  };
  return key(search) === key(current);
};

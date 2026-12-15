/** The three numbers on a sport desk's hero, from the games it already loaded. Pure, so it is tested. */
export type DeskGame = {
  start: string;
  status?: string | null;
  /** ESPN's event id, to match the live feed. */
  providerId?: string | null;
};
/** A game's state on the live ESPN feed the desk's "Live now" board shows. */
export type FeedGame = { id: string; state: "pre" | "in" | "post" };

const LIVE =
  /IN_PROGRESS|HALFTIME|END_PERIOD|IN PROGRESS|LIVE|SHOOTOUT|OVERTIME|FIRST_HALF|SECOND_HALF/i;
const DONE = /FINAL|CANCEL|POSTPON|SUSPEND|FORFEIT|ABANDON/i;

const dayET = (t: number) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(t);

export const isLiveStatus = (s?: string | null) =>
  !!s && LIVE.test(s) && !DONE.test(s);
export const isDoneStatus = (s?: string | null) => !!s && DONE.test(s);

/**
 * With the live feed, a game it carries counts as live or done by the feed, so the hero agrees with
 * the "Live now" board beside it. Games the feed doesn't carry, or no feed, fall back to stored status.
 */
export function deskStats(
  games: DeskGame[],
  now = Date.now(),
  feed?: FeedGame[] | null,
) {
  const today = dayET(now);
  const state = new Map((feed ?? []).map((f) => [f.id, f.state]));
  let onToday = 0,
    live = 0,
    ahead = 0;
  for (const g of games) {
    const t = Date.parse(g.start);
    if (!Number.isFinite(t)) continue;
    if (dayET(t) === today) onToday++;
    const fed = g.providerId ? state.get(g.providerId) : undefined;
    const isLive = fed ? fed === "in" : isLiveStatus(g.status);
    const isDone = fed ? fed === "post" : isDoneStatus(g.status);
    if (isLive) live++;
    else if (!isDone && t > now) ahead++;
  }
  return { today: onToday, live, ahead };
}

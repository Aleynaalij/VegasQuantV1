/** The three numbers on a sport desk's hero, from the games it already loaded. Pure, so it is tested. */
export type DeskGame = { start: string; status?: string | null };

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

export function deskStats(games: DeskGame[], now = Date.now()) {
  const today = dayET(now);
  let onToday = 0,
    live = 0,
    ahead = 0;
  for (const g of games) {
    const t = Date.parse(g.start);
    if (!Number.isFinite(t)) continue;
    if (dayET(t) === today) onToday++;
    if (isLiveStatus(g.status)) live++;
    else if (!isDoneStatus(g.status) && t > now) ahead++;
  }
  return { today: onToday, live, ahead };
}

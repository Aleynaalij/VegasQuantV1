// Display only. Slate boundaries, quote timestamps and freshness all stay on their own clocks.
// Every game time on Vegas Quant reads in Eastern time, labeled ET (audit, Dec 25: one page showed
// "2:00 PM ET" in its hero and "7:00 PM UTC" in its list for the same tip-off).
const options: Intl.DateTimeFormatOptions = {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/New_York",
};
const local = new Intl.DateTimeFormat("en-US", options);
const withDay = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  ...options,
  weekday: "short",
});

export function gameStartLabel(start: string | number, weekday = false) {
  const date = new Date(start);
  return Number.isFinite(date.getTime())
    ? (weekday ? withDay : local).format(date) + " ET"
    : "Time TBD";
}

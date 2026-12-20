// Display only. Slate boundaries, quote timestamps and freshness all stay on their own clocks.
const options: Intl.DateTimeFormatOptions = {
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
};
const local = new Intl.DateTimeFormat("en-US", options);
const withDay = new Intl.DateTimeFormat("en-US", { ...options, weekday: "short" });

export function gameStartLabel(start: string | number, weekday = false) {
  const date = new Date(start);
  return Number.isFinite(date.getTime())
    ? (weekday ? withDay : local).format(date)
    : "Time TBD";
}

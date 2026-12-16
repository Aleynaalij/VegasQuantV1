const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

// Fixed four-month blocks share the historical reads across matchups and weeks.
export function historyBlocks(now: number) {
  const date = new Date(now);
  const month = Math.floor(date.getUTCMonth() / 4) * 4;
  return Array.from({ length: 9 }, (_, i) => {
    const start = Date.UTC(date.getUTCFullYear(), month - 4 * i, 1);
    return [
      iso(start),
      iso(Math.min(now, Date.UTC(date.getUTCFullYear(), month - 4 * i + 4, 0))),
    ] as const;
  });
}

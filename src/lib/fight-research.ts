import type { Coverage, Item } from "./combat-coverage";
import { foldName } from "./boxing-fighters";

// Heading-level groups only. A shared date or city never identifies an odds market.
export function boxingGroups(rows: Item[], query: string) {
  const groups = new Map<string, Item[]>();
  for (const row of rows) {
    const key = JSON.stringify([row.date, row.detail]);
    const group = groups.get(key) ?? [];
    if (!group.some((r) => r.title === row.title)) group.push(row);
    groups.set(key, group);
  }
  const term = foldName(query);
  return [...groups.values()]
    .filter((group) =>
      group.some((r) => foldName(r.title + " " + r.detail).includes(term)),
    )
    .sort((a, b) => a[0].date.localeCompare(b[0].date));
}

export function researchQuery(q: string, boxing: boolean) {
  const name = foldName(q);
  return boxing && ["tank", "tank davis", "gervonta tank davis"].includes(name)
    ? "Gervonta Davis"
    : q;
}

// Text matches are discovery links only. Do not infer results, bookings, or records.
export function relatedCoverage(data: Coverage, query: string) {
  const term = foldName(query);
  if (term.length < 3) return [];
  const seen = new Set<string>();
  const rows = [...data.calendar, ...data.results, ...data.news];
  return rows
    .filter((r) => {
      const key = r.url + "|" + r.title;
      if (seen.has(key)) return false;
      seen.add(key);
      const text = foldName(r.title + " " + (r.url.split("/").at(-1) ?? ""));
      return (" " + text + " ").includes(" " + term + " ");
    })
    .slice(0, 5);
}

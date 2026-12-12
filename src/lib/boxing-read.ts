/**
 * The boxing desk's read of a fight (Mike, Dec 12: "match predictions ... good data"). Two parts,
 * both labelled for what they are:
 *  - the books' view (members): each fighter's consensus no-vig win chance from the moneyline,
 *    the chance it goes the distance, and the rounds line. Market prices, not a pick.
 *  - the record (everyone, approved profiles only): KO rate, recent form, time out of the ring,
 *    reach edge. Facts from the fighters' records.
 */
import type { Fighter } from "./ufc-card";
import { moneylineFor, type MarketBoard } from "./ufc-odds";
import { DIVISIONS } from "./boxing-wiki";

export type BooksView = {
  win: [number | null, number | null];
  distance: number | null;
  rounds: { point: number; over: number | null } | null;
};

/** The books' consensus from a bout's boards; null when there is no moneyline consensus. */
export function booksView(
  boards: MarketBoard[],
  a: string,
  b: string,
): BooksView | null {
  const wa = moneylineFor(boards, a)?.fair ?? null;
  const wb = moneylineFor(boards, b)?.fair ?? null;
  const dist = boards
    .find((m) => m.market === "fight_distance" || m.market === "goes_the_distance")
    ?.rows.find((r) => /^yes\b/i.test(r.label));
  const tot = boards.find((m) => m.market === "total_rounds" || m.market === "totals");
  const over = tot?.rows.find((r) => /^over\b/i.test(r.label) && r.point !== null);
  if (wa === null && wb === null && !dist?.fair && !over) return null;
  return {
    win: [wa, wb],
    distance: dist?.fair ?? null,
    rounds: over ? { point: over.point!, over: over.fair } : null,
  };
}

const months = (from: string, now: number) =>
  Math.floor((now - Date.parse(`${from}T00:00:00Z`)) / (30.44 * 86400000));

/** Short facts from one fighter's record, strongest first; empty without a profile. */
export function fighterFacts(f: Fighter, other: Fighter, now: number): string[] {
  const out: string[] = [];
  const fin = f.finish;
  if (fin && fin.losses === 0 && fin.wins >= 5) out.push("Unbeaten");
  if (fin && fin.wins >= 5)
    out.push(`${Math.round((fin.winBy.ko / fin.wins) * 100)}% of wins by KO`);
  const last = f.history.slice(0, 5);
  if (last.length >= 3) {
    const w = last.filter((h) => h.result === "W").length;
    out.push(`Won ${w} of last ${last.length}`);
  }
  const lastDate = f.history[0]?.date;
  if (lastDate) {
    const m = months(lastDate, now);
    if (m >= 12) out.push(`${Math.floor(m / 12) > 1 ? `${Math.floor(m / 12)} years` : "A year+"} since last fight`);
    else if (m >= 0) out.push(m <= 1 ? "Fought within the last month" : `${m} months since last fight`);
  }
  if (f.reachIn !== null && other.reachIn !== null && f.reachIn - other.reachIn >= 2)
    out.push(`+${Math.round(f.reachIn - other.reachIn)}" reach`);
  return out;
}

const ORDER = new Map<string, number>(DIVISIONS.map((d, i) => [d, i]));
/** Divisions present, lightest first, for the filter chips. */
export function divisionChips(divisions: (string | null)[]): string[] {
  return [...new Set(divisions.filter((d): d is string => !!d))].sort(
    (x, y) => (ORDER.get(x) ?? 99) - (ORDER.get(y) ?? 99),
  );
}

/**
 * The fight to feature from one day's card: the one with the most known about both fighters
 * (profiles, then priced markets), later start breaking ties (main events go last).
 */
export function featuredIndex(
  cards: { a: Fighter; b: Fighter; start: string; markets: number }[],
): number {
  let best = -1;
  let score = -Infinity;
  cards.forEach((c, i) => {
    const s =
      (c.a.record ? 100 : 0) +
      (c.b.record ? 100 : 0) +
      (c.a.headshot ? 10 : 0) +
      (c.b.headshot ? 10 : 0) +
      Math.min(c.markets, 9) +
      Date.parse(c.start) / 1e13;
    if (s > score) {
      score = s;
      best = i;
    }
  });
  return best;
}

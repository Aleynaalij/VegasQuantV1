// PropLine's stored #697361 names the wrong Charlo brother. The organizer confirms
// Jermell vs Brock Jarvis: https://www.premierboxingchampions.com/bouts/408003
// The time below is the stored row's identity discriminator, not an official ring-walk time.
// Do not let a later name correction reattribute historical prices keyed only by bout ID.
const CHARLO_JARVIS_ID = "697361";
const LISTED_START = Date.parse("2026-12-13T04:30:00Z");
export const BOXING_PRICES_HELD = "Prices unavailable while we verify the matchup.";

export function boxingPricesAllowed(id: string): boolean {
  return id !== CHARLO_JARVIS_ID;
}

export function verifyBoxingBout<T extends {
  id: string; home: string; away: string; starts_at: string;
}>(bout: T): T | null {
  if (boxingPricesAllowed(bout.id)) return bout;
  if (
    (bout.home !== "Jermall Charlo" && bout.home !== "Jermell Charlo") ||
    bout.away !== "Brock Jarvis" ||
    Date.parse(bout.starts_at) !== LISTED_START
  ) return null;
  return { ...bout, home: "Jermell Charlo" };
}

export function filterBoxingPrices<T extends { bout_id: string }>(rows: readonly T[]): T[] {
  return rows.filter((row) => boxingPricesAllowed(row.bout_id));
}

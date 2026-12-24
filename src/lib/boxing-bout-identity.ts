// PropLine's stored #697361 names the wrong Charlo brother. The organizer confirms
// Jermell vs Brock Jarvis: https://www.premierboxingchampions.com/bouts/408003
// The time below is the stored row's identity discriminator, not an official ring-walk time.
// Do not let a later name correction reattribute historical prices keyed only by bout ID.
const CHARLO_JARVIS_ID = "697361";
const LISTED_START = Date.parse("2026-12-13T04:30:00Z");
export const BOXING_PRICES_HELD = "Prices unavailable while we verify the matchup.";

type BoutIdentity = { id: string; home: string; away: string; starts_at: string };
const DUBAI_EVENT = "2026-12-24";
export const DUBAI_PROMOTER_URL = "https://www.mostvaluablepromotions.com/event/paul-vs-doumbe/";
const fighterPair = (a: string, b: string) =>
  [a, b].map((name) => name.trim().toLowerCase()).sort().join("|");
const oldDubaiPair = fighterPair("Nelvie Tiafack", "Seun Salami");
const newDubaiPair = fighterPair("Nelvie Tiafack", "Sergio Sarabia");

export function dubaiReplacement(a: string, b: string, localDate: string): "old" | "new" | null {
  if (localDate !== DUBAI_EVENT) return null;
  const pair = fighterPair(a, b);
  return pair === oldDubaiPair ? "old" : pair === newDubaiPair ? "new" : null;
}

function dubaiBout(bout: BoutIdentity) {
  const time = Date.parse(bout.starts_at);
  if (!Number.isFinite(time)) return null;
  const localDate = new Date(time + 4 * 3600000).toISOString().slice(0, 10);
  // Keep the known pair held through a nearby book-listed time change.
  if (localDate < "2026-12-23" || localDate > "2026-12-25") return null;
  return dubaiReplacement(bout.home, bout.away, DUBAI_EVENT);
}

// The named replacement is verified by the promoter, but no provider-ID mapping
// is independently certified. Do not reuse either identity's prices until it is.
export function boxingPricesAllowed(bout: string | BoutIdentity): boolean {
  return typeof bout === "string"
    ? bout !== CHARLO_JARVIS_ID
    : bout.id !== CHARLO_JARVIS_ID && dubaiBout(bout) === null;
}

export function verifyBoxingBout<T extends {
  id: string; home: string; away: string; starts_at: string;
}>(bout: T): T | null {
  // The cancelled opponent's row must leave the market board, not be relabelled
  // with an invented start or reassigned historical ID. Calendar supplies the
  // independently confirmed replacement even if only the stale row is listed.
  if (dubaiBout(bout) === "old") return null;
  if (boxingPricesAllowed(bout.id)) return bout;
  if (
    (bout.home !== "Jermall Charlo" && bout.home !== "Jermell Charlo") ||
    bout.away !== "Brock Jarvis" ||
    Date.parse(bout.starts_at) !== LISTED_START
  ) return null;
  return { ...bout, home: "Jermell Charlo" };
}

export function filterBoxingPrices<T extends { bout_id: string }>(
  rows: readonly T[], allowedIds?: ReadonlySet<string>,
): T[] {
  return rows.filter((row) =>
    boxingPricesAllowed(row.bout_id) && (!allowedIds || allowedIds.has(row.bout_id)),
  );
}

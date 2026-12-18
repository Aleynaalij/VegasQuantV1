import { nbaMatchupSheetReference } from "./nba-matchup-sheet";
import type { PublicationPost } from "./zone-publication-card";

export type SheetPin = {
  id: string;
  matchup: string;
  tip: string | null;
};

const etDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Calendar day in Eastern time, as YYYY-MM-DD. */
export function easternDay(at: Date) {
  return etDate.format(at);
}

function tipMinutes(tip: string | null) {
  const m = tip?.match(/^(\d{1,2}):(\d{2}) (AM|PM) ET$/);
  if (!m) return Number.POSITIVE_INFINITY;
  return ((Number(m[1]) % 12) + (m[3] === "PM" ? 12 : 0)) * 60 + Number(m[2]);
}

/**
 * Today's (Eastern) NBA matchup cheat sheets from the verified Dealer feed,
 * one per matchup (the newest post wins), ordered by tip time.
 */
export function todaysSheetPins(
  posts: PublicationPost[],
  now: Date = new Date(),
): SheetPin[] {
  const today = easternDay(now);
  const byMatchup = new Map<string, SheetPin & { at: number }>();
  for (const p of posts) {
    const at = Date.parse(p.created_at);
    if (!Number.isFinite(at) || easternDay(new Date(at)) !== today) continue;
    if (!nbaMatchupSheetReference(p)) continue;
    const line = p.body.match(
      /^RESEARCH ONLY · ([A-Z]{2,4} @ [A-Z]{2,4}) · [^·\n]+ · (\d{1,2}:\d{2} (?:AM|PM) ET)[ \t]*$/m,
    );
    const matchup =
      line?.[1] ?? p.title.replace(/^NBA Matchup Cheat Sheet · /, "").trim();
    if (!matchup) continue;
    const previous = byMatchup.get(matchup);
    if (previous && previous.at >= at) continue;
    byMatchup.set(matchup, { id: p.id, matchup, tip: line?.[2] ?? null, at });
  }
  return [...byMatchup.values()]
    .sort(
      (a, b) =>
        tipMinutes(a.tip) - tipMinutes(b.tip) ||
        a.matchup.localeCompare(b.matchup),
    )
    .map(({ id, matchup, tip }) => ({ id, matchup, tip }));
}

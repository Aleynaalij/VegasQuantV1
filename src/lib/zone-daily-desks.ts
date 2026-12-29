import { recoveryDesk } from "./sports";
import { isZoneSport, zoneSportKeys, zoneSportLabel, type ZoneSport } from "./zone-sports";
import type { ResearchPin } from "./zone-sheet-pins";

/** The legacy builder shortcut is navigation, not a Dealer publication. */
export function isDailyDeskShortcut(pin: ResearchPin): boolean {
  return pin.href === "/nhl?tab=cheat-sheet";
}

export function dailyPublicationPins(pins: readonly ResearchPin[]): ResearchPin[] {
  return pins.filter(pin => !isDailyDeskShortcut(pin));
}

type DeskGroup = { label: string; href: string | null; pins: ResearchPin[] };

function pinSport(pin: ResearchPin): ZoneSport | null {
  // Only recognize the actual route, explicit Zone sport parameter or sport label,
  // not substrings in a post ID or matchup name.
  try {
    const url = new URL(pin.href, "https://vegasquant.app");
    const root = url.pathname.split("/")[1];
    const key = root === "community" ? url.searchParams.get("sport") : root;
    if (isZoneSport(key)) return key;
  } catch {
    // A malformed pin must not hide navigation to the desks.
  }
  return zoneSportKeys().find((sport) =>
    new RegExp(`^${zoneSportLabel(sport)}\\b`, "i").test(pin.detail),
  ) ?? null;
}

/** Desk navigation is independent of publication availability. Never synthesize pins. */
export function dailyDeskGroups(pins: readonly ResearchPin[]): DeskGroup[] {
  const groups = new Map<ZoneSport, DeskGroup>(zoneSportKeys().map((sport) => [
    sport, { label: zoneSportLabel(sport), href: recoveryDesk("/" + sport).home, pins: [] },
  ]));
  const other: DeskGroup = { label: "Research", href: null, pins: [] };
  for (const pin of pins) {
    const sport = pinSport(pin);
    (sport ? groups.get(sport)! : other).pins.push(pin);
  }
  return [...groups.values(), ...(other.pins.length ? [other] : [])];
}

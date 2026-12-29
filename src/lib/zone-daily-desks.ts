import { isZoneSport, zoneSportKeys, zoneSportLabel, type ZoneSport } from "./zone-sports";
import type { ResearchPin } from "./zone-sheet-pins";

/** The cheat sheet builders, by sport. Navigation, not Dealer publications. */
export const DAILY_DESK_SHORTCUTS = { nba: "/nba?tab=cheat-sheet", nhl: "/nhl?tab=cheat-sheet" } as const;
export type ShortcutSport = keyof typeof DAILY_DESK_SHORTCUTS;

export function isDailyDeskShortcut(pin: ResearchPin): boolean {
  return Object.values(DAILY_DESK_SHORTCUTS).includes(pin.href as never);
}

/** The builder shortcut offered for a sport, if any. */
export function shortcutSport(pin: ResearchPin): ShortcutSport | null {
  return (Object.keys(DAILY_DESK_SHORTCUTS) as ShortcutSport[]).find(k => DAILY_DESK_SHORTCUTS[k] === pin.href) ?? null;
}

export function dailyPublicationPins(pins: readonly ResearchPin[]): ResearchPin[] {
  return pins.filter(pin => !isDailyDeskShortcut(pin));
}

type CardGroup = { label: string; pins: ResearchPin[] };

function pinSport(pin: ResearchPin): ZoneSport | null {
  // Only recognize the actual route, explicit Zone sport parameter or sport label,
  // not substrings in a post ID or matchup name.
  try {
    const url = new URL(pin.href, "https://vegasquant.app");
    const root = url.pathname.split("/")[1];
    const key = root === "community" ? url.searchParams.get("sport") : root;
    if (isZoneSport(key)) return key;
  } catch {
    // A malformed pin falls back to the sport label in its detail.
  }
  return zoneSportKeys().find((sport) =>
    new RegExp(`^${zoneSportLabel(sport)}\\b`, "i").test(pin.detail),
  ) ?? null;
}

/**
 * Daily Cards lists only today's cards, grouped by sport (Mike, Dec 29: both
 * menus without clutter). Desk navigation lives in the Sports Desk menu, so a
 * sport without a card today gets no section. NBA and NHL keep their sections when
 * their builder shortcut is offered. Never synthesize pins.
 */
export function dailyCardGroups(pins: readonly ResearchPin[], shortcuts: readonly ShortcutSport[] | boolean = false): CardGroup[] {
  // `true` is the original NHL-only shortcut.
  const offered: readonly ZoneSport[] = shortcuts === true ? ["nhl"] : shortcuts === false ? [] : shortcuts;
  const groups = new Map<ZoneSport, CardGroup>(zoneSportKeys().map((sport) => [
    sport, { label: zoneSportLabel(sport), pins: [] },
  ]));
  const other: CardGroup = { label: "Research", pins: [] };
  for (const pin of pins) {
    const sport = pinSport(pin);
    (sport ? groups.get(sport)! : other).pins.push(pin);
  }
  return [...groups.entries()]
    .filter(([sport, group]) => group.pins.length > 0 || offered.includes(sport))
    .map(([, group]) => group)
    .concat(other.pins.length ? [other] : []);
}

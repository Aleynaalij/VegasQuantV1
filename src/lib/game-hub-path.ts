import type { LiveSport } from "./live-scores";

const SLUG = /^[a-z0-9-]{1,120}$/i;
const TAB = /^[a-z]{1,16}$/;
const BASE: Record<LiveSport, string> = {
  nfl: "/matchups",
  nba: "/nba/games",
  nhl: "/nhl/games",
  ncaab: "/ncaab/games",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A game's hub, optionally landing on a section (live, reads, props, picks, research, zone…) via
 * #game-<section>. An NBA game id (not a slug) goes through /game/nba/<id>, which looks the slug up
 * (the section rides along as ?tab= there).
 */
export function gameHubPath(sport: LiveSport, slug: string, tab?: string | null) {
  if (sport === "nba" && UUID.test(slug))
    return `/game/nba/${slug.toLowerCase()}${tab && TAB.test(tab) ? `?tab=${tab}` : ""}`;
  if (!SLUG.test(slug)) return BASE[sport];
  const hash = tab && TAB.test(tab) ? `#game-${tab}` : "";
  return `${BASE[sport]}/${encodeURIComponent(slug)}${hash}`;
}

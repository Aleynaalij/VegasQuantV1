import type { LiveSport } from "./live-scores";

export function normalizedSlug(value: unknown) {
  if (typeof value !== "string" || value.length > 120) return null;
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[_ -]+/g, "-");
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) &&
    !["undefined", "null"].includes(slug)
    ? slug
    : null;
}

export function eventId(slug: string) {
  return /^(?:[a-z0-9]+-){2,}([0-9]{1,12})$/.exec(slug)?.[1] ?? null;
}

// Only aliases actually present on this event (including a reversed venue) qualify.
export function canonicalGameSlug(
  request: string,
  row: {
    provider_id: string;
    slug: string;
    payload_slug?: string | null;
  },
) {
  const slug = normalizedSlug(request);
  if (!slug || normalizedSlug(row.slug) !== row.slug) return null;
  if (slug === row.slug) return row.slug;
  const id = eventId(slug);
  if (!id || id !== row.provider_id) return null;
  return [row.slug, normalizedSlug(row.payload_slug)].some((alias) => {
    if (!alias || eventId(alias) !== id) return false;
    const parts = alias.split("-");
    return (
      slug === alias ||
      (parts.length === 3 && slug === [parts[1], parts[0], id].join("-"))
    );
  })
    ? row.slug
    : null;
}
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
export function gameHubPath(
  sport: LiveSport,
  slug: string,
  tab?: string | null,
) {
  if (sport === "nba" && UUID.test(slug))
    return `/game/nba/${slug.toLowerCase()}${tab && TAB.test(tab) ? `?tab=${tab}` : ""}`;
  const safe = normalizedSlug(slug);
  if (!safe) return "/" + sport;
  const hash = tab && TAB.test(tab) ? `#game-${tab}` : "";
  return `${BASE[sport]}/${encodeURIComponent(safe)}${hash}`;
}

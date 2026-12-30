/**
 * Home headlines (Mike, Dec 12): approved headlines from public.home_headlines(), shaped for the
 * Home hero. Only fields Home needs survive, the link stays in-app, and the picture is an ESPN
 * headshot (by ESPN athlete id) or team logos, never an arbitrary URL from the row.
 */
export type HeadlineKind = "big_game" | "result" | "matchup" | "custom";
export type HeadlineSport = "nba" | "nhl" | "ncaab" | "soccer" | "nfl" | "other";
export type Headline = {
  id: string;
  kind: HeadlineKind;
  sport: HeadlineSport;
  headline: string;
  dek: string | null;
  player: string | null;
  link: string | null;
  sourceUrl: string | null;
  /** Headshot, else the two teams' logos, else nothing. */
  photo: string | null;
  logos: string[];
  /** Teams in reading order (away then home for a matchup), each with its abbreviation so a
   * tile still says who it is before, or without, its logo. */
  teams: { abbr: string; logo: string | null }[];
  /** Drawn artwork for a card with no headshot or teams: the cheat-sheet builder's own sheet, or
   * boxing gloves for a fight story (Mike, Dec 24: no licensed fight photos, so no photo at all). */
  art: "cheat-sheet" | "fight" | null;
  /** What the eyebrow and desk button call the sport: "Boxing" or "UFC" for a fight story. */
  label: string;
};

const KINDS: HeadlineKind[] = ["big_game", "result", "matchup", "custom"];
const SPORTS: HeadlineSport[] = ["nba", "nhl", "ncaab", "soccer", "nfl", "other"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = /^\d{1,12}$/;
const ABBR = /^[A-Za-z0-9]{1,6}$/;
const CHEAT_SHEET = /^\/(nba|nhl|nfl|ncaab)\/cheat-sheet(\/|\?|$)/;
const FIGHT = /^\/(boxing|ufc)(\/|\?|$)/;
const LINK = /^\/[A-Za-z0-9/_.?=&-]{0,120}$/;

const text = (v: unknown, max: number) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;

export const headshotUrl = (sport: HeadlineSport, id: string) =>
  (sport === "nba" || sport === "nhl" || sport === "nfl") && ID.test(id)
    ? `https://a.espncdn.com/i/headshots/${sport}/players/full/${id}.png`
    : null;

/** ESPN logos: NBA, NHL and NFL by abbreviation; college and soccer by ESPN team id. */
export function teamLogo(sport: HeadlineSport, abbr: unknown, id: unknown) {
  if ((sport === "nba" || sport === "nhl" || sport === "nfl") && typeof abbr === "string" && ABBR.test(abbr))
    return `https://a.espncdn.com/i/teamlogos/${sport}/500/${abbr.toLowerCase()}.png`;
  if (typeof id === "string" && ID.test(id)) {
    if (sport === "ncaab") return `https://a.espncdn.com/i/teamlogos/ncaa/500/${id}.png`;
    if (sport === "soccer") return `https://a.espncdn.com/i/teamlogos/soccer/500/${id}.png`;
  }
  return null;
}

const abbr = (v: unknown) => (typeof v === "string" && ABBR.test(v) ? v.toUpperCase() : "");

/**
 * ESPN serves its full-size PNGs (headshots are about 1000px wide) through a resizing endpoint
 * too; Home asks for the size it draws, so images arrive with the card instead of after it.
 */
export function sized(url: string, w: number, h: number) {
  const m = url.match(/^https:\/\/a\.espncdn\.com(\/i\/[a-z0-9/_-]+\.png)$/i);
  return m ? `https://a.espncdn.com/combiner/i?img=${m[1]}&w=${w}&h=${h}` : url;
}

/** A safe https source link for "Source", or null. */
function source(v: unknown) {
  if (typeof v !== "string") return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Parse the RPC payload; anything malformed is dropped, never shown half-formed. */
export function parseHeadlines(data: unknown, max = 6): Headline[] {
  if (!Array.isArray(data)) return [];
  const out: Headline[] = [];
  for (const r of data as Record<string, unknown>[]) {
    if (!r || typeof r !== "object") continue;
    const id = typeof r.id === "string" && UUID.test(r.id) ? r.id : null;
    const kind = KINDS.includes(r.kind as HeadlineKind) ? (r.kind as HeadlineKind) : null;
    const sport = SPORTS.includes(r.sport as HeadlineSport) ? (r.sport as HeadlineSport) : null;
    const headline = trimLead(text(r.headline, 90), kind);
    if (!id || !kind || !sport || !headline || headline.length < 8) continue;
    const athlete = typeof r.athlete_id === "string" ? r.athlete_id : "";
    const logos = [
      teamLogo(sport, r.team_abbr, r.team_id),
      teamLogo(sport, r.opp_abbr, r.opp_id),
    ].filter((x): x is string => !!x);
    const team = { abbr: abbr(r.team_abbr), logo: teamLogo(sport, r.team_abbr, r.team_id) };
    const opp = { abbr: abbr(r.opp_abbr), logo: teamLogo(sport, r.opp_abbr, r.opp_id) };
    const link = typeof r.link === "string" && LINK.test(r.link) && !r.link.includes("..") ? r.link : null;
    const teams = (kind === "matchup" ? [opp, team] : [team, opp]).filter((t) => t.abbr);
    out.push({
      id,
      kind,
      sport,
      headline,
      dek: text(r.dek, 160),
      player: text(r.player, 60),
      link,
      sourceUrl: source(r.source_url),
      photo: headshotUrl(sport, athlete),
      logos: logos.length === 2 ? logos : logos.slice(0, 1),
      teams,
      label: link?.startsWith("/ufc") && FIGHT.test(link) ? "UFC" : link && FIGHT.test(link) ? "Boxing" : SPORT_LABEL[sport],
      art: typeof r.link !== "string" ? null : CHEAT_SHEET.test(r.link) ? "cheat-sheet" : FIGHT.test(r.link) ? "fight" : null,
    });
    if (out.length >= max) break;
  }
  return out;
}

export const KIND_LABEL: Record<HeadlineKind, string> = {
  big_game: "Big game",
  result: "Upset",
  matchup: "Big matchup",
  custom: "Headline",
};
export const SPORT_LABEL: Record<HeadlineSport, string> = {
  nba: "NBA",
  nhl: "NHL",
  ncaab: "NCAAB",
  soccer: "Premier League",
  nfl: "NFL",
  other: "Sports",
};

// The eyebrow already says "Big matchup" or "Upset", so the card drops the same words from the
// front of the drafted headline (Mike, Dec 12). The queue keeps the text as drafted.
const LEADS: Partial<Record<HeadlineKind, RegExp>> = {
  matchup: /^big matchup:\s*/i,
  result: /^upset:\s*/i,
};
function trimLead(headline: string | null, kind: HeadlineKind | null) {
  if (!headline || !kind) return headline;
  const lead = LEADS[kind];
  const out = lead ? headline.replace(lead, "") : headline;
  return out ? out.charAt(0).toUpperCase() + out.slice(1) : out;
}

/** The news ticker's short tag before each story, as in the mockup (NBA, NFL, NHL, SOCCER...). */
export function tickerTag(h: Pick<Headline, "sport" | "label">) {
  if (h.label === "UFC" || h.label === "Boxing") return h.label.toUpperCase();
  return h.sport === "other" ? "SPORTS" : h.sport.toUpperCase();
}

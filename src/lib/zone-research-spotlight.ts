import { tonightWindow, statusLabel, startLabel, type TonightGame } from "./vq-tonight";
import { zone2Publication } from "./zone2";
import { nbaMatchupSheetReference } from "./nba-matchup-sheet";
import { watcherRows, zoneSleeperReleaseId } from "./zone-publication-card";
import type { DealerPost } from "./dealer-post";

const ET = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
const sports = { nfl: "NFL", nba: "NBA", nhl: "NHL", ncaab: "NCAAB", soccer: "Soccer", ufc: "UFC", boxing: "Boxing" } as const;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const SPOTLIGHT_LIMIT = 100;
const MAX_READ_AGE_MS = 2 * 60000;
const RECENT_WINDOW_MS = 48 * 3600000;

export type SpotlightPublication = { id: string; label: string; href: string; publishedAt: string; today: boolean };
export type SpotlightRead = { uid: string; publisher: string; checkedAt: number; posts: DealerPost[] | null };
export type ResearchSpotlight = {
  status: "loading" | "unavailable" | "ready";
  publication: SpotlightPublication | null;
  // These are bounded authorized publication records, not a count of available sportsbook quotes.
  observed: number | null;
  // Current readers do not expose source-bound affirmative availability for these players.
  fresh: null;
  eligible: 0 | null;
  ranked: 0 | null;
  bounded: boolean;
};
const unknown = (status: "loading" | "unavailable"): ResearchSpotlight => ({
  status, publication: null, observed: null, fresh: null, eligible: null, ranked: null, bounded: false,
});
const hasSport = (s: string): s is keyof typeof sports =>
  Object.prototype.hasOwnProperty.call(sports, s);
function labelFor(p: DealerPost, sport: keyof typeof sports) {
  const c = p.card || "";
  if (sport === "nba" && /^nba-threes:/.test(c)) return "NBA 3PT Volume";
  if (sport === "nhl" && /^nhl-charts:/.test(c)) return "NHL matchup charts";
  if (sport === "nfl" && /^nfl-wr:/.test(c)) return "NFL wide receiver research";
  if (sport === "nfl" && /^nfl-dvp:/.test(c)) return "NFL defense research";
  if (sport === "nba" && nbaMatchupSheetReference(p)) return "NBA matchup cheat sheet";
  // No player, side, line or odds in a neutral spotlight. The original publication remains linked.
  return sports[sport] + " Dealer research";
}
function recognized(p: DealerPost) {
  const c = p.card || "";
  if (/^nba-threes:/.test(c) && p.sport !== "nba") return false;
  if (/^nhl-charts:/.test(c) && p.sport !== "nhl") return false;
  if (/^nfl-(wr|dvp):/.test(c) && p.sport !== "nfl") return false;
  return zone2Publication(p) || (p.sport === "nba" && !!nbaMatchupSheetReference(p));
}

/**
 * An editorial index, not a new pick generator. Existing NBA/NFL injury ingestion explicitly
 * omits Active statuses and lacks positive exact athlete/fixture availability receipt. A price or
 * last-10 record cannot repair that gap. No line is certified in this reader.
 */
export function researchSpotlight(
  uid: string | null, publisher: string | undefined, read: SpotlightRead | null, now = Date.now(),
): ResearchSpotlight {
  if (!uid) return unknown("unavailable");
  if (!read || read.uid !== uid) return unknown("loading");
  if (!publisher || !read.publisher || read.publisher !== publisher) return unknown("unavailable");
  if (!Number.isFinite(read.checkedAt) || !Number.isFinite(now) ||
      read.checkedAt > now || now - read.checkedAt > MAX_READ_AGE_MS || !Array.isArray(read.posts) || read.posts.length > SPOTLIGHT_LIMIT)
    return unknown("unavailable");

  const seen = new Set<string>();
  const today = ET.format(now);
  const posts = read.posts.filter(p => {
    if (!p || typeof p.id !== "string" || !uuid.test(p.id) || seen.has(p.id) ||
        p.user_id !== publisher || p.kind !== "talk" || !hasSport(p.sport) ||
        typeof p.title !== "string" || typeof p.body !== "string" || !Array.isArray(p.legs) ||
        typeof p.created_at !== "string" || (p.card != null && typeof p.card !== "string") || !recognized(p) ||
        /^Live pick update$|watchlist|early watchers|worth a dollar|sleeper|hail mary|parlay ticket/i.test(p.title) ||
        watcherRows(p) || zoneSleeperReleaseId(p)) return false;
    const at = Date.parse(p.created_at);
    if (!Number.isFinite(at) || at > now || now - at > RECENT_WINDOW_MS) return false;
    seen.add(p.id);
    return true;
  }).sort((a,b) => Date.parse(b.created_at)-Date.parse(a.created_at) || a.id.localeCompare(b.id));
  const todays = posts.filter(p => ET.format(Date.parse(p.created_at)) === today);
  // Prefer a real same-day publication. A previous publication is explicitly archival, not a live pick.
  const latest = todays[0] || posts[0];
  const publication = latest && hasSport(latest.sport) ? {
    id: latest.id, label: labelFor(latest, latest.sport),
    href: `/community?sport=${latest.sport}&post=${encodeURIComponent(latest.id)}#post-${encodeURIComponent(latest.id)}`,
    publishedAt: latest.created_at, today: ET.format(Date.parse(latest.created_at)) === today,
  } : null;
  return { status: "ready", publication, observed: todays.length, fresh: null,
    eligible: 0, ranked: 0, bounded: read.posts.length >= SPOTLIGHT_LIMIT };
}

/** Only same-day, valid schedule records; never infer odds, favorite or availability.
 * Prefer a scheduled upcoming game, then a reported in-progress game, then a reported final. */
export function spotlightMatchup(rows: readonly TonightGame[], now:number) {
  if(!Number.isFinite(now))return null;
  const day=tonightWindow(now);
  const ranked=rows.flatMap(g=>{
    const start=Date.parse(g.start),status=statusLabel(g.status);
    if(!Number.isFinite(start)||start<day.start||start>=day.end||g.tbd||!g.home.trim()||!g.away.trim()||
      !/^\/(nba\/games|nhl\/games|ncaab\/games|matchups)\/[a-z0-9][a-z0-9-]{0,119}$/.test(g.href))return [];
    const scheduled=!g.status||/^(STATUS_)?(SCHEDULED|PRE_GAME|PREGAME)$/i.test(g.status);
    const rank=scheduled&&start>now?0:status==="In progress"?1:status==="Final"?2:-1;
    if(rank<0)return [];
    return [{g,start,rank,label:`${sports[g.sport]} · ${status??startLabel(g)}`}];
  }).sort((a,b)=>a.rank-b.rank||(a.rank===0?a.start-b.start:b.start-a.start));
  const selected=ranked[0];
  return selected?{away:selected.g.away,home:selected.g.home,href:selected.g.href,label:selected.label}:null;
}

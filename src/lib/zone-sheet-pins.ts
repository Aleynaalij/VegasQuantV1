import { threesCardDay } from "./nba-threes-card";
import { nhlChartRef } from "./nhl-chart-package";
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

const NBA_BUILDER: ResearchPin = { label: "NBA Cheat Sheet", detail: "Build your own", href: "/nba?tab=cheat-sheet" };

export type ZonePinSport = "all" | "nba" | "nhl";
/**
 * `pdf`: the card as a PDF (Daily Cards open these, Mike Dec 29); `members`: that PDF needs the
 * member's sign-in, so it is fetched with their token rather than linked.
 */
export type ResearchPin = { label: string; detail: string; href: string; pdf?: string; members?: boolean };

function postHref(sport: "nba" | "nhl", id: string) {
  const key = encodeURIComponent(id);
  return `/community?sport=${sport}&post=${key}#post-${key}`;
}

/** Accept only the already verified Dealer feed; a title alone is not a publication marker. */
export function todaysResearchPins(
  nba: PublicationPost[],
  nhl: PublicationPost[],
  sport: ZonePinSport,
  now = new Date(),
): ResearchPin[] {
  const today = easternDay(now);
  const postedToday = (p: PublicationPost) => {
    const at = Date.parse(p.created_at);
    return Number.isFinite(at) && at <= now.getTime() && easternDay(new Date(at)) === today;
  };
  const newestFirst = (a: PublicationPost, b: PublicationPost) =>
    Date.parse(b.created_at) - Date.parse(a.created_at) || a.id.localeCompare(b.id);
  const volume = sport === "nhl" ? undefined : nba.filter((p) =>
    p.sport === "nba" && postedToday(p) && threesCardDay(p.card) === today
  ).sort(newestFirst)[0];
  const sheets = sport === "nhl" ? [] : todaysSheetPins(nba.filter(postedToday), now).map((p) => ({
    label: p.matchup, detail: p.tip ? `NBA · ${p.tip}` : "NBA matchup",
    href: `/nba/matchup-sheet/${encodeURIComponent(p.id)}`,
    pdf: `/api/zone/card-pdf/sheet/${encodeURIComponent(p.id)}`, members: true,
  }));
  const charts: ResearchPin[] = [];
  if (sport !== "nba") {
    const seen = new Set<string>();
    for (const p of nhl.filter(postedToday).sort(newestFirst)) {
      const ref = p.sport === "nhl" ? nhlChartRef(p.card)?.toLowerCase() : null;
      const matchup = /^NHL Charts · (.{1,80})$/.exec(p.title)?.[1];
      if (!ref || seen.has(ref)) continue;
      seen.add(ref);
      charts.push({ label: matchup ?? "NHL matchup", detail: "Dealer chart", href: postHref("nhl", p.id),
        pdf: `/api/zone/card-pdf/nhl/${ref}` });
    }
  }
  return [
    ...(volume ? [{ label: "3PT Volume", detail: "NBA · TheDealer", href: postHref("nba", volume.id),
      pdf: `/api/zone/card-pdf/threes/${today}` }] : []),
    // Both builders sit side by side in The Zone's Daily Cards (Mike, Dec 29).
    ...(sport === "all" ? [NBA_BUILDER] : []),
    ...(sport !== "nba" ? [{ label: "NHL Cheat Sheet", detail: "Build your own", href: "/nhl?tab=cheat-sheet" }] : []),
    ...sheets.flatMap((p, i) => charts[i] ? [p, charts[i]] : [p]),
    ...charts.slice(sheets.length),
  ];
}

export type ResearchPinsState = {
  status: "loading" | "ready" | "unavailable";
  pins: ResearchPin[];
};

/** A null read is unavailable, never evidence of an empty slate. Keep successful sources only. */
export function researchPinsReadState(
  nba: PublicationPost[] | null,
  nhl: PublicationPost[] | null,
  sport: ZonePinSport,
  now = new Date(),
): ResearchPinsState {
  const nbaFailed = sport !== "nhl" && nba === null;
  const nhlFailed = sport !== "nba" && nhl === null;
  const nbaAvailable = sport !== "nhl" && !nbaFailed;
  const nhlAvailable = sport !== "nba" && !nhlFailed;
  const pins = nbaAvailable && nhlAvailable ? todaysResearchPins(nba!, nhl!, "all", now) :
    // The Zone (all sports) keeps the NBA builder when only the NHL read failed, as it keeps NHL's.
    nbaAvailable ? [...todaysResearchPins(nba!, [], "nba", now), ...(sport === "all" ? [NBA_BUILDER] : [])] :
    nhlAvailable ? todaysResearchPins([], nhl!, "nhl", now) : [];
  return { status: nbaFailed || nhlFailed ? "unavailable" : "ready", pins };
}

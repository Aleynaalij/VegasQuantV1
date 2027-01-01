import { threesCardDay } from "./nba-threes-card";
import { nhlChartRef } from "./nhl-chart-package";
import { nbaMatchupSheetReference } from "./nba-matchup-sheet";
import { type PublicationPost } from "./zone-publication-card";
import { easternDay } from "./zone-sheet-pins";

/** Derived from existing authorized Dealer feed rows only. No fetch, no extra
 * recommendation, no inferred eligibility. Publication day is not source freshness. */
export type DailyCardKind = "3pt-volume" | "matchup-cheat-sheet" | "nhl-charts" |
  "nfl-wr" | "nfl-dvp";
export type DailyCard = { id: string; sport: string; type: DailyCardKind; title: string;
  publishedAt: string; day: string; href: string; sourceFreshness: "unknown" };
type DealerRow = PublicationPost & { user_id: string };
export type DailyCardsInput =
  | { state: "auth-required" | "error" | "loading" }
  | { state: "ready"; publisherId: string | null; rows: readonly DealerRow[]; complete: boolean };
export type DailyCardsResult =
  | { state: "auth-required" | "error" | "loading"; cards: [] }
  | { state: "ready"; cards: DailyCard[]; complete: boolean };
const id = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function dailyCards(input: DailyCardsInput, now = new Date()): DailyCardsResult {
  if (input.state !== "ready") return {state:input.state,cards:[]};
  if (!Number.isFinite(now.getTime()) || !input.publisherId || !id.test(input.publisherId))
    return {state:"ready",cards:[],complete:false};
  const today = easternDay(now);
  const byId = new Map<string,DealerRow[]>();
  for(const row of input.rows) {
    if(!row || typeof row.id !== "string") continue;
    const prior = byId.get(row.id) ?? [];
    prior.push(row); byId.set(row.id,prior);
  }
  const cards: DailyCard[] = [];
  const seen = new Set<string>();
  const sorted = [...byId.values()].filter(a=>a.length===1).map(a=>a[0])
    .sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||a.id.localeCompare(b.id));
  for (const p of sorted) {
    const at = Date.parse(p.created_at);
    if (!id.test(p.id) || p.user_id !== input.publisherId || !Number.isFinite(at) ||
        at > now.getTime() || easternDay(new Date(at)) !== today ||
        typeof p.title !== "string" || !p.title.trim() || p.title.length>180 ||
        typeof p.body !== "string" || !Array.isArray(p.legs) || p.legs.length !== 0) continue;
    // Featured menu links to non-pick research publications only; do not present
    // a held/expired or legacy selection as actionable or a current pick.
    let type: DailyCardKind | null = null;
    let unique = p.id;
    if (p.sport === "nba" && threesCardDay(p.card) === today) {
      type="3pt-volume"; unique="nba-volume:"+today;
    } else if (p.sport === "nba" && nbaMatchupSheetReference(p)) {
      type="matchup-cheat-sheet";
      unique="nba-sheet:"+JSON.stringify(nbaMatchupSheetReference(p));
    } else if (p.sport === "nhl" && nhlChartRef(p.card)) {
      type="nhl-charts"; unique="nhl:"+nhlChartRef(p.card);
    } else if (p.sport === "nfl") {
      const m = /^nfl-(wr|dvp):(\d{4}-\d{2}-\d{2}):([1-9]|1[0-8])$/.exec(p.card ?? "");
      if (m && m[2] === today) { type=m[1]==="wr"?"nfl-wr":"nfl-dvp"; }
    }
    // Generic automated marker also represents recommendation releases;
    // do not infer a non-pick research type merely from that marker or empty legs.
    if (!type || seen.has(unique)) continue;
    seen.add(unique);
    const key = encodeURIComponent(p.id);
    const href = type === "matchup-cheat-sheet" ? `/nba/matchup-sheet/${key}` :
      `/community?sport=${encodeURIComponent(p.sport)}&post=${key}#post-${key}`;
    cards.push({id:p.id,sport:p.sport,type,title:p.title,publishedAt:p.created_at,
      day:today,href,sourceFreshness:"unknown"});
  }
  return {state:"ready",cards,complete:input.complete && byId.size===input.rows.length};
}

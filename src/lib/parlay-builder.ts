import { homeWeekStart } from "./home-week";
import { stamped, type LegForm } from "./leg-rules";
export type PublishedLeg = {
  leg_key: string;
  name: string;
  market: string;
  matchup: string;
  game_id: string | null;
  kind: string;
  /** Structured American odds printed at publication, when the leg had one. */
  odds?: number | string | null;
  quote: string | null;
  quote_observed_at: string | null;
  published_at: string;
  expires_at: string;
  result: string | null;
  research_withdrawn_at?: string | null;
  why: string;
  risk: string;
  copy_text: string | null;
  recommendation?: {
    edge_pp: number;
    model_id: string;
    validation_url: string;
  } | null;
};
export type MemberParlay = {
  community_post_id?: string | null;
  id: string;
  title: string;
  legs: PublishedLeg[];
  created_at: string;
  expires_at: string;
};
export type LegStatFilter =
  | "all"
  | "receiving"
  | "passing"
  | "rushing"
  | "receptions";

export function legStatType(leg: PublishedLeg): LegStatFilter {
  const line = parlayCopyLine(leg) || "";
  if (/\breceiving\b/i.test(line)) return "receiving";
  if (/\bpassing\b/i.test(line)) return "passing";
  if (/\brushing\b/i.test(line)) return "rushing";
  if (/\b(receptions|catches)\b/i.test(line)) return "receptions";
  return "all";
}

/** Historical form/price screen, not model approval. Legacy export retained for consumers. */
export function vqApprovedLeg(
  leg: PublishedLeg,
  form?: LegForm,
  lastPrice?: number,
): boolean {
  const price = Number(leg.odds);
  return (
    !leg.result &&
    !leg.research_withdrawn_at &&
    leg.odds != null &&
    stamped({
      price: Number.isFinite(price) ? price : null,
      lastPrice,
      form,
      market: leg.market,
      matchup: leg.matchup,
      pickOfDay: leg.kind === "PICK_OF_DAY",
    })
  );
}

export function filterPublishedLegs(
  rows: PublishedLeg[],
  type: LegStatFilter,
  search: string,
  approvedOnly: boolean,
  approvedKeys: Set<string>,
): PublishedLeg[] {
  const term = search.trim().toLowerCase();
  return rows.filter(
    (leg) =>
      (type === "all" || legStatType(leg) === type) &&
      (!approvedOnly || approvedKeys.has(leg.leg_key)) &&
      `${leg.name} ${leg.market} ${leg.matchup}`.toLowerCase().includes(term),
  );
}
const stat =
  /(?:over\s+|under\s+)?\d+(?:\.\d+)?\+?\s+(?:(?:receiving|rushing|passing)\s+(?:yards|yds)|receptions|catches)\b/i;
/** Only player + stat; never copy the game, phase, date, price or explanatory prose. */
export function parlayCopyLine(
  leg: Pick<PublishedLeg, "name" | "market">,
): string | null {
  const target = leg.market.match(stat)?.[0];
  const player = leg.name.trim();
  if (target && player && !/[\r\n]/.test(player) && !stat.test(player))
    return `${player} ${target}`;
  if (leg.market === "Player Prop") {
    const match = player.match(new RegExp(`^(.+?)\\s+(${stat.source})$`, "i"));
    if (match) return `${match[1]} ${match[2]}`;
  }
  return null;
}
export function legFamily(leg: PublishedLeg): string {
  const line = parlayCopyLine(leg) || "";
  const match = line.match(stat);
  return `${leg.game_id}:${line.slice(0, match?.index).trim().toLowerCase()}:${match?.[0]
    .replace(/^(?:over|under)\s+/i, "")
    .replace(/[\d.+]/g, "")
    .trim()
    .toLowerCase()
    .replace(/yds/g, "yards")
    .replace(/catches/g, "receptions")}`;
}
export function canBuildWith(leg: PublishedLeg, now = Date.now()): boolean {
  return Boolean(
    leg.game_id &&
      !leg.result &&
      !leg.research_withdrawn_at &&
      Date.parse(leg.expires_at) > now &&
      !/quarter|half|live/i.test(leg.market) &&
      parlayCopyLine(leg),
  );
}
export function weeklyLegs(
  rows: PublishedLeg[],
  now = new Date(),
): PublishedLeg[] {
  const seen = new Set<string>();
  return rows
    .filter(
      (r) =>
        parlayCopyLine(r) &&
        Date.parse(r.published_at) >= Date.parse(homeWeekStart(now)),
    )
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))
    .filter((r) => {
      const key = `${r.game_id || r.matchup}:${parlayCopyLine(r)?.toLowerCase() || `${r.name}:${r.market}`.toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
export function selectionError(
  chosen: PublishedLeg[],
  next: PublishedLeg,
  now = Date.now(),
): string | null {
  if (!canBuildWith(next, now))
    return "This leg is closed or unavailable for a new lay.";
  if (
    chosen.some(
      (r) => r.leg_key === next.leg_key || legFamily(r) === legFamily(next),
    )
  )
    return "Choose one target per player and stat. Remove the existing target first.";
  return null;
}
export function parlayCopy(legs: PublishedLeg[]): string {
  const lines = legs.map(parlayCopyLine);
  if (lines.some((l) => !l)) throw Error("A player/stat line is missing.");
  return lines.join("\n");
}

/** Reuse current catalog rows only; saved snapshots remain historical. */
export function reusableSelections(
  keys: string[],
  catalog: PublishedLeg[],
  now = Date.now(),
) {
  const legs: PublishedLeg[] = [];
  for (const key of [...new Set(keys)]) {
    const leg = catalog.find((row) => row.leg_key === key);
    if (leg && !selectionError(legs, leg, now)) legs.push(leg);
  }
  return { legs, skipped: new Set(keys).size - legs.length };
}

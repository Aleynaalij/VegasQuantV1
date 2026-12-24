import type { PropSport } from "./lay-slip";
import { researchPrefix } from "./research-desk";

/**
 * Player research lives on each sport's desk. Old research links
 * (/<sport>/research, /<sport>?tab=research) keep every filter (q, player,
 * market, sort, league…) and land on the research section, or on the
 * Dealer reports for ?view=reports. NBA research sits in the Prop Finder tab.
 */
export function researchOnDesk(
  sport: PropSport,
  query: Record<string, string | string[] | undefined>,
) {
  const p = new URLSearchParams();
  if (sport === "nba" && query.view !== "reports") p.set("tab", "props");
  // The standalone page searched every game; the desk scopes to the selected
  // one, so a bookmarked player from another matchup would vanish.
  if (query.view !== "reports" && !query.scope && sport !== "nba")
    p.set("scope", "all");
  // NBA research shares its page with the Prop Finder board: its keys are namespaced.
  const prefix = researchPrefix(sport, true);
  for (const [k, v] of Object.entries(query))
    if (k !== "tab" && k !== "view" && k !== "sport")
      for (const x of Array.isArray(v) ? v : v === undefined ? [] : [v])
        p.append(k === "league" ? k : prefix + k, x);
  const search = p.toString();
  return (
    "/" +
    sport +
    (search ? "?" + search : "") +
    "#" +
    sport +
    (query.view === "reports" ? "-reports" : "-research")
  );
}

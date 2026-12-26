import { nbaSource, type NbaGame, type NbaObservation } from "./nba-board";

const label = (value: unknown) => typeof value === "string" ? value.trim() : "";
const key = (value: string) => value.toLowerCase().replace(/\s+/g, " ");
function athleteId(value: unknown) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === "string" && value.trim() && value.trim() !== "0") return value.trim();
  return "";
}

export type NbaInjuryReport = {
  row: NbaObservation;
  identity: "provider-id" | "name-only";
  conflict: boolean;
};

/** Source clock orders reported injury revisions, unlike market receipt revisions.
 * Team-level observations are not an official fixture-specific clearance list. */
export function nbaInjuryEvidence(
  observations: NbaObservation[],
  game: Pick<NbaGame, "id" | "away_team" | "home_team" | "away_abbreviation" | "home_abbreviation">,
  now: number,
) {
  const teams = new Map<string, string>();
  const teamPairs = [[game.away_team, game.away_abbreviation], [game.home_team, game.home_abbreviation]] as const;
  for (const [name, abbreviation] of teamPairs) {
    teams.set(key(name), key(name));
    if (abbreviation) teams.set(key(abbreviation), key(name));
  }
  const reports = new Map<string, NbaInjuryReport>();
  let unresolved = 0;
  for (const row of observations) {
    if (row.kind !== "injury" || row.game_id !== game.id) continue;
    const team = label(row.payload.team), player = label(row.payload.player);
    const status = label(row.payload.status), provider = label(row.provider);
    const source = nbaSource(row.source);
    const time = Date.parse(row.observed_at || ""), receipt = Date.parse(row.recorded_at);
    if (!teams.has(key(team)) || !player || !status || !provider || !source
      || !Number.isFinite(time) || !Number.isFinite(receipt)
      || time > receipt || receipt > now) {
      unresolved++;
      continue;
    }
    const id = athleteId(row.payload.athlete_id);
    // Do not merge a name-only observation with an athlete-ID report.
    const identity = id ? "provider-id" : "name-only";
    const group = JSON.stringify([provider, source, teams.get(key(team)), identity, id || key(player)]);
    const prior = reports.get(group);
    if (!prior || Date.parse(prior.row.observed_at!) < time) {
      reports.set(group, { row, identity, conflict: false });
    } else if (Date.parse(prior.row.observed_at!) === time) {
      const conflict = prior.conflict || key(label(prior.row.payload.status)) !== key(status);
      // Deterministic display representative; disagreement remains explicitly unknown.
      reports.set(group, { row: row.id > prior.row.id ? row : prior.row, identity, conflict });
    }
  }
  return {
    rows: [...reports.values()].sort((a, b) =>
      Date.parse(b.row.observed_at!) - Date.parse(a.row.observed_at!) || a.row.id.localeCompare(b.row.id)),
    unresolved,
  };
}

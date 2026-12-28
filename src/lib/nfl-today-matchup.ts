/** Proposed source-bound context. RPC has already enforced exact leg, roster ID, game/market,
 * current membership and packet currency. No raw packet, source locator or hash reaches UI.
 * This is a qualitative historical caution rule, not a forecast or an action authorization.
 */
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? v as Obj : {};
const integer = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const date = (v: unknown) => typeof v === "string" && /(?:Z|[+-]\d{2}:\d{2})$/.test(v) && Number.isFinite(Date.parse(v)) ? Date.parse(v) : NaN;
function sample(d: unknown, v: unknown, o: unknown, asOf: number, max: number) {
  if (!Array.isArray(d) || !Array.isArray(v) || !Array.isArray(o) ||
      d.length !== v.length || d.length !== o.length || d.length > max ||
      new Set(d.map(date)).size !== d.length ||
      d.some(x => !Number.isFinite(date(x)) || date(x) >= asOf) ||
      v.some(x => !integer(x) || Math.abs(x) > 1000) ||
      o.some(x => !integer(x) || x < 1 || x > 200)) return null;
  return { dates: d as string[], values: v as number[], opportunities: o as number[] };
}
export function verifiedNflMatchup(input: unknown, now: number, kickoff: number) {
  const p = obj(input), recorded = date(p.recordedAt), expiry = date(p.expiresAt);
  if (p.version !== "source-matchup-v1" || !Number.isFinite(recorded) || !Number.isFinite(expiry) ||
      recorded > now || expiry <= now || expiry > kickoff || expiry <= recorded ||
      expiry - recorded > 8 * 3600000 || !integer(p.rank) || p.rank < 1 || p.rank > 32 ||
      p.of !== 32 || !integer(p.games) || p.games < 3 || p.games > 17 ||
      typeof p.allowed !== "number" || !Number.isFinite(p.allowed) || Math.abs(p.allowed) > 1000) return null;
  const recent = sample(p.recentDates, p.recentValues, p.recentOpportunities, recorded, 5);
  const comparable = sample(p.comparableDates, p.comparableValues, p.comparableOpportunities, recorded, 17);
  if (!recent || recent.dates.length === 0 || !comparable) return null;
  const observed = date(p.availabilityObservedAt);
  const availability = p.availability === "UNKNOWN" ? "UNKNOWN" :
    ["NO_DESIGNATION","OUT","DOUBTFUL","QUESTIONABLE","ACTIVE"].includes(String(p.availability)) &&
    Number.isFinite(observed) && observed <= recorded && now - observed <= 48 * 3600000
      ? String(p.availability) : "UNKNOWN";
  const adverse = ["OUT","DOUBTFUL","QUESTIONABLE"].includes(availability);
  // Strong defense + independently dated sample warrants caution, even if game-day
  // availability remains unknown. Do not confuse rank with chance of the prop clearing.
  const tough = p.rank <= 8 && comparable.dates.length >= 3 && recent.dates.length === 5;
  return {
    rank: p.rank, games: p.games, allowed: p.allowed, recordedAt: new Date(recorded).toISOString(),
    recent, comparable, availability, availabilityObservedAt: availability !== "UNKNOWN" ? new Date(observed).toISOString() : null,
    caution: adverse || tough,
    reason: adverse ? "Official report contains an adverse game designation." : tough
      ? "Opponent ranks in the strictest allowance quartile for this position and market; historical comparable sample is available."
      : "Dated matchup evidence is available; complete current-game context is not yet verified.",
  };
}

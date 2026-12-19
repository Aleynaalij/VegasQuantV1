/**
 * When the other competitions spend The Odds API credits. They price on the same rhythm as the
 * Premier League (lines through the day, props twice before kickoff), on their own daily budget
 * ("competitions" in sports_feed_settings), so neither side can starve the other.
 */
const MIN = 60000,
  H = 60 * MIN;
/** Daily credit cap for every non-EPL competition together (mirrors sports_reserve_credits). */
export const COMPETITION_CAP = 1500;
/** Lines for one league: every 30 minutes inside 2 hours of its next kickoff, every 2 hours inside
 *  a day, every 8 hours inside a week, and never with nothing on its schedule. */
export function competitionLinesDue(kickoffs: number[], last: number | null, now: number) {
  const next = kickoffs.filter((t) => Number.isFinite(t) && t > now && t <= now + 7 * 24 * H).sort((a, b) => a - b)[0];
  if (next === undefined) return false;
  if (last === null || !Number.isFinite(last)) return true;
  const ahead = next - now;
  const gap = ahead <= 2 * H ? 30 * MIN : ahead <= 24 * H ? 2 * H : 8 * H;
  return now - last >= gap - MIN;
}
/** Per-league line pull times carried between runs: valid league keys and past times only. */
export function linesCache(raw: unknown, leagues: readonly string[], now: number) {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>))
    if (leagues.includes(k) && typeof v === "string" && Number.isFinite(Date.parse(v)) && Date.parse(v) <= now)
      out[k] = v;
  return out;
}

import { z } from "zod";
import type { LiveGame } from "./live-scores";
import type { MatchupGame } from "./matchups";
import type { Stored } from "./nfl-slate";

const side = z.object({
  team: z.string(),
  score: z.union([
    z.string().regex(/^\d{1,3}$/),
    z.number().int().nonnegative(),
  ]),
});
const result = z.object({
  away: side,
  home: side,
  status: z.object({
    type: z.object({
      state: z.literal("post"),
      completed: z.literal(true),
      shortDetail: z.string().optional(),
    }),
  }),
});
type Game = Pick<
  MatchupGame,
  "id" | "kickoff" | "away_team" | "home_team" | "kickoff_tbd"
>;
export function storedFinal(g: Game, rows: Stored[]): LiveGame | undefined {
  const latest = rows
    .filter(
      (r) =>
        r.game_id === g.id &&
        r.kind === "score" &&
        Date.parse(r.recorded_at) >= Date.parse(g.kickoff),
    )
    .sort((a, b) => Date.parse(b.recorded_at) - Date.parse(a.recorded_at))[0];
  const s = result.safeParse(latest?.payload).data;
  if (
    !s ||
    g.kickoff_tbd ||
    s.away.team !== g.away_team ||
    s.home.team !== g.home_team
  )
    return;
  const team = (v: typeof s.away) => ({
    name: v.team,
    abbreviation: "",
    score: Number(v.score),
  });
  return {
    id: g.id,
    start: g.kickoff,
    state: "post",
    detail: s.status.type.shortDetail || "Final",
    away: team(s.away),
    home: team(s.home),
  };
}
// The last two-sided FanDuel quote actually captured before kickoff.
// Ignore in-play changes and do not substitute a projection.
export function pregameTotal(g: Game, rows: Stored[]) {
  const start = Date.parse(g.kickoff);
  if (g.kickoff_tbd) return;
  const quotes = rows
    .filter(
      (r) =>
        r.game_id === g.id &&
        r.kind === "odds" &&
        r.payload?.market === "totals" &&
        r.payload.book === "FanDuel" &&
        Date.parse(r.recorded_at) < start &&
        Date.parse(r.recorded_at) >= start - 6 * 3600000,
    )
    .sort((a, b) => Date.parse(b.recorded_at) - Date.parse(a.recorded_at));
  const q = quotes[0];
  if (!q || quotes[1]?.recorded_at === q.recorded_at) return;
  const observed = Date.parse(q.observed_at || "");
  if (
    !(observed >= start - 6 * 3600000 && observed < start) ||
    (q.payload?.provider_updated_at &&
      !(Date.parse(q.payload.provider_updated_at) < start))
  )
    return;
  const o = q.payload?.outcomes;
  if (!Array.isArray(o) || o.length !== 2) return;
  const over = o.find((v) => v?.name === "Over")?.point;
  if (
    typeof over === "number" &&
    Number.isFinite(over) &&
    over > 0 &&
    over === o.find((v) => v?.name === "Under")?.point
  )
    return over;
}
export function finalLine(score?: LiveGame, total?: number) {
  if (score?.state !== "post") return;
  const a = score.away.score,
    h = score.home.score;
  if (
    a === null ||
    h === null ||
    !Number.isInteger(a) ||
    !Number.isInteger(h) ||
    a < 0 ||
    h < 0
  )
    return;
  const grade =
    total === undefined
      ? null
      : a + h > total
        ? "Over"
        : a + h < total
          ? "Under"
          : "Push";
  return {
    grade,
    label: a + "–" + h + (grade ? " · " + grade + " " + total : ""),
  };
}

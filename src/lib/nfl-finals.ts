import { z } from "zod";
import type { LiveGame } from "./live-scores";
import type { MatchupGame } from "./matchups";
import type { Stored } from "./nfl-slate";

const side = z.object({
  team: z.string(),
  score: z.union([
    z.string().regex(/^\d{1,3}$/),
    z.number().int().nonnegative().max(999),
  ]),
});
const result = z.object({
  away: side,
  home: side,
  status: z.object({
    type: z.object({
      name: z.enum([
        "STATUS_FINAL",
        "STATUS_FINAL_OVERTIME",
        "STATUS_FINAL_2OT",
      ]),
      state: z.literal("post"),
      completed: z.literal(true),
      shortDetail: z.string().optional(),
    }),
  }),
});
type Game = Pick<
  MatchupGame,
  "id" | "kickoff" | "away_team" | "home_team" | "kickoff_tbd" | "provider_id"
>;
const identity = z.object({
  away: z.object({ team: z.string() }),
  home: z.object({ team: z.string() }),
  status: z.object({ type: z.object({ name: z.string() }) }),
});
const retractions = new Set([
  "STATUS_CANCELED",
  "STATUS_CANCELLED",
  "STATUS_POSTPONED",
  "STATUS_SUSPENDED",
  "STATUS_ABANDONED",
]);
export type StoredFinalState = { kind: "absent" | "conflict" | "retracted" } | { kind: "verified"; score: LiveGame };
export function storedFinalState(g: Game, rows: Stored[]): StoredFinalState {
  const start = Date.parse(g.kickoff);
  // ESPN's collector binds each score to the exact provider game URL.
  if (
    g.kickoff_tbd ||
    !Number.isFinite(start) ||
    !g.provider_id ||
    !/^\d+$/.test(g.provider_id)
  )
    return { kind: "absent" };
  const source = "https://www.espn.com/nfl/game/_/gameId/" + g.provider_id;
  const receipts = rows.flatMap((row) => {
    const recorded = Date.parse(row.recorded_at);
    if (
      row.game_id !== g.id ||
      row.kind !== "score" ||
      row.source !== source ||
      !(recorded >= start)
    )
      return [];
    const identified = identity.safeParse(row.payload).data;
    if (
      !identified ||
      identified.away.team !== g.away_team ||
      identified.home.team !== g.home_team
    )
      return [];
    const observed =
      row.observed_at === null ? null : Date.parse(row.observed_at);
    if (observed !== null && !(observed >= start && observed <= recorded))
      return [];
    const score = result.safeParse(row.payload).data;
    const retracted = retractions.has(identified.status.type.name);
    if (!score && !retracted) return [];
    const key = score
      ? Number(score.away.score) + ":" + Number(score.home.score)
      : "retracted";
    return [{ score, key, observed }];
  });
  if (!receipts.length) return { kind: "absent" };
  // Current ESPN ingestion fingerprints payloads but supplies no provider
  // observation time. Arrival time cannot establish correction precedence.
  // Identical scores are harmless; conflicting untimed receipts fail closed.
  const keys = new Set(receipts.map((r) => r.key));
  if (keys.size > 1 && receipts.some((r) => r.observed === null)) return { kind: "conflict" };
  const newest = Math.max(...receipts.map((r) => r.observed ?? -Infinity));
  const latest = receipts.filter((r) => (r.observed ?? -Infinity) === newest);
  if (new Set(latest.map((r) => r.key)).size !== 1) return { kind: "conflict" };
  // Deterministic selection for duplicate scores, independent of input order.
  const s = latest
    .map((r) => r.score)
    .filter((v) => v !== undefined)
    .sort((a, b) =>
      (a.status.type.shortDetail || "").localeCompare(
        b.status.type.shortDetail || "",
      ),
    )[0];
  if (!s) return { kind: "retracted" };
  const team = (v: typeof s.away) => ({
    name: v.team,
    abbreviation: "",
    score: Number(v.score),
  });
  return { kind: "verified", score: {
    id: g.id,
    start: g.kickoff,
    state: "post",
    detail: s.status.type.shortDetail || "Final",
    away: team(s.away),
    home: team(s.home),
  }};
}
export function storedFinal(g: Game, rows: Stored[]): LiveGame | undefined {
  const state = storedFinalState(g, rows);
  return state.kind === "verified" ? state.score : undefined;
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

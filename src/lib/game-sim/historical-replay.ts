import { z } from "zod";

export const REPLAY_SCHEMA = "vq-nfl-replay/1";
const score = z.object({ home: z.number().int().nonnegative(), away: z.number().int().nonnegative() });
const state = z.object({
  period: z.number().int().positive(),
  clock_s: z.number().int().min(0).max(900).nullable(),
  possession: z.enum(["home", "away"]).nullable(),
  score: score.nullable(),
});
const event = z.object({
  id: z.string().min(1),
  sequence: z.number().int().nonnegative(),
  kind: z.string().min(1),
  before: state,
  after: state,
  yards: z.number().int().nullable(),
});
const source = z.object({
  url: z.string().url(),
  retrieved_at: z.string().datetime({ offset: true }),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  attribution: z.string().min(1),
  display_license: z.string().min(1),
});
const base = z.object({ schema_version: z.literal(REPLAY_SCHEMA), game_id: z.string().min(1) });
const game = base.extend({
  teams: z.object({ home: z.string().min(1), away: z.string().min(1) }),
  final_score: score,
  events: z.array(event).min(1),
});
export const replaySchema = z.discriminatedUnion("status", [
  game.extend({ status: z.literal("verified"), source }),
  game.extend({ status: z.literal("fixture"), source: z.null() }),
  base.extend({ status: z.literal("unavailable"), reason: z.literal("no_verified_replay") }),
]).superRefine((replay, ctx) => {
  if (replay.status === "unavailable") return;
  const ids = new Set<string>();
  const reject = (message: string) => ctx.addIssue({ code: "custom", message });
  for (const [index, play] of replay.events.entries()) {
    if (play.sequence !== index || ids.has(play.id)) reject("Invalid event identity or source order");
    ids.add(play.id);
    const prior = replay.events[index - 1]?.after;
    for (const [before, after] of [[play.before, play.after], ...(prior ? [[prior, play.before]] : [])]) {
      if (after.period < before.period ||
          (after.period === before.period && before.clock_s !== null &&
            after.clock_s !== null && after.clock_s > before.clock_s)) reject("Clock or period moved backwards");
      if (before.score && after.score &&
          (after.score.home < before.score.home || after.score.away < before.score.away)) reject("Score decreased");
    }
  }
  const final = replay.events.at(-1)?.after.score;
  if (!final || final.home !== replay.final_score.home || final.away !== replay.final_score.away)
    reject("Final score mismatch");
});

const fixtureId = "fixture-historical-replay";
export function historicalReplay(gameId: string, includeFixture: boolean): z.infer<typeof replaySchema> {
  const base = { schema_version: REPLAY_SCHEMA, game_id: gameId } as const;
  if (gameId !== fixtureId || !includeFixture)
    return { ...base, status: "unavailable", reason: "no_verified_replay" };

  const opening = { period: 4, clock_s: 8, possession: "away", score: { home: 7, away: 6 } };
  const turnover = { ...opening, clock_s: 4, possession: "home" };
  const final = { ...turnover, clock_s: 0, possession: null };
  return replaySchema.parse({
    ...base,
    status: "fixture",
    source: null,
    teams: { home: "Fixture Home", away: "Fixture Away" },
    final_score: final.score,
    events: [
      { id: "fixture-0", sequence: 0, kind: "interception", before: opening, after: turnover, yards: null },
      { id: "fixture-1", sequence: 1, kind: "kneel", before: turnover, after: final, yards: null },
    ],
  });
}

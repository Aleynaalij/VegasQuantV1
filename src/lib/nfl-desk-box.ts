import type { CounterInput } from "./nfl-counter";
import type { CreditBox } from "./nfl-credit";
import { z } from "zod";

const boxSchema = z.object({
  event: z.string(),
  season: z.number().int(),
  start: z.number(),
  observed: z.number(),
  phase: z.enum(["in", "post"]),
  teams: z.array(z.string()).length(2),
  credits: z.array(
    z.object({
      player: z.string(),
      team: z.string(),
      stats: z.record(z.string(), z.number().int()),
    }),
  ),
});
export function deskEvents(
  cards: ReadonlyArray<{ baseline?: CounterInput | null }>,
  now: number,
) {
  return [
    ...new Set(
      cards.flatMap(({ baseline: b }) =>
        b &&
        !b.final &&
        b.start <= now &&
        now - b.start < 7 * 86400000 &&
        /^\d{1,15}$/.test(b.event)
          ? [b.event]
          : [],
      ),
    ),
  ].sort();
}
export function acceptDeskBox(
  event: string,
  raw: unknown,
  now: number,
  previous?: CreditBox,
): CreditBox | undefined {
  const b = boxSchema.safeParse(raw).data;
  if (
    !b ||
    b.event !== event ||
    b.observed > now ||
    b.start > b.observed ||
    b.teams[0] === b.teams[1] ||
    (previous &&
      (b.observed <= previous.observed ||
        b.start !== previous.start ||
        b.season !== previous.season ||
        (previous.phase === "post" && b.phase !== "post")))
  )
    return previous;
  return b;
}

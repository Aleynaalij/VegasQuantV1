import { z } from "zod";
import { runErrors, simEvent, type SimRun } from "./contract";
import fixture from "./replay-fixture.json";

/**
 * NFL historical replay: one completed game, play by play (REPLAY-001; contract proposed to
 * Codex on #65). The file carries the game, its final score, where the plays came from, and the
 * plays themselves, using the simulator's existing event schema unchanged. It maps onto the
 * renderer's run shape, and the existing run checks apply. Nothing here repairs, fills or
 * invents a play or a stat.
 *
 * kind "source": real plays from a named, licensed provider. These need provenance and render as
 *   mode historical_replay.
 * kind "fixture": made-up plays between fictional teams, to build and test the screen. These need
 *   a "fixture-" game id and render as a demo (is_demo), never as a real game.
 */
export const REPLAY_SCHEMA = "vq-nfl-replay/0.1";

const team = z.object({
  id: z.string().min(1),
  abbr: z.string().min(1),
  name: z.string().min(1),
});
const score = z.object({
  home: z.number().int().min(0),
  away: z.number().int().min(0),
});

export const replayFile = z.object({
  schema_version: z.literal(REPLAY_SCHEMA),
  kind: z.enum(["source", "fixture"]),
  game: z.object({
    game_id: z.string().min(1),
    kickoff: z.string().min(1),
    teams: z.object({ home: team, away: team }),
    final: score,
  }),
  source: z
    .object({
      provider: z.string().min(1),
      license: z.string().min(1),
      retrieved_at: z.string().min(1),
      url: z.string().url(),
      content_hash: z.string().min(1),
    })
    .nullable(),
  events: z.array(simEvent),
  /** Jersey numbers (and ESPN ids, for headshots) of the players in the plays, by player id. */
  roster: z
    .record(
      z.string(),
      z.object({
        number: z.number().int().min(0).max(99).nullable(),
        espn_id: z.string().regex(/^\d{1,12}$/).nullable(),
      }),
    )
    .optional(),
});
export type ReplayFile = z.infer<typeof replayFile>;

export type Replay = {
  kind: ReplayFile["kind"];
  run: SimRun;
  final: ReplayFile["game"]["final"];
  source: ReplayFile["source"];
  roster: NonNullable<ReplayFile["roster"]>;
};

/** A replay the screen can show, or the reasons it can't. */
export function parseReplay(
  input: unknown,
): { ok: true; replay: Replay } | { ok: false; errors: string[] } {
  const parsed = replayFile.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      errors: parsed.error.issues.map(
        (i) => `${i.path.join(".") || "replay"}: ${i.message}`,
      ),
    };
  const f = parsed.data;
  const errors: string[] = [];
  if (f.kind === "source" && !f.source)
    errors.push(
      "source replays need provenance (provider, license, url, hash)",
    );
  if (f.kind === "fixture" && f.source)
    errors.push("a fixture can't claim a source");
  if (f.kind === "fixture" && !f.game.game_id.startsWith("fixture-"))
    errors.push('a fixture game id must start with "fixture-"');
  if (f.kind === "source" && f.game.game_id.startsWith("fixture-"))
    errors.push("a source replay can't use a fixture game id");
  const last = f.events[f.events.length - 1];
  if (
    last &&
    (last.score_after.home !== f.game.final.home ||
      last.score_after.away !== f.game.final.away)
  )
    errors.push(
      `final score ${f.game.final.away}-${f.game.final.home} doesn't match the last play (${last.score_after.away}-${last.score_after.home})`,
    );
  const first = f.events[0];
  if (first && (first.score_before.home !== 0 || first.score_before.away !== 0))
    errors.push(
      "the first play must start 0-0; a replay must be the whole game",
    );

  const fx = f.kind === "fixture";
  const run: SimRun = {
    schema_version: "0",
    run_id: `replay:${f.game.game_id}`,
    mode: fx ? "demo" : "historical_replay",
    is_demo: fx,
    status: "complete",
    blockers: [],
    game: {
      game_id: f.game.game_id,
      kickoff: f.game.kickoff,
      teams: f.game.teams,
    },
    model_version: fx ? "replay-fixture" : "play-by-play",
    artifact_hash: f.source?.content_hash ?? null,
    generation_time: f.source?.retrieved_at ?? f.game.kickoff,
    historical_cutoff: null,
    runs: { requested: 0, actual: 0 },
    replay: {
      seed: null,
      selection: {
        method: fx ? "fixture" : "recorded_game",
        description: fx
          ? "Fictional teams and made-up plays, used to build and test the replay screen. Not a real game."
          : `Recorded plays from ${f.source?.provider ?? "an unnamed provider"}.`,
        distance: null,
      },
    },
    distributions: null,
    scenario: null,
    events: f.events,
  };
  errors.push(...runErrors(run));
  return errors.length
    ? { ok: false, errors }
    : {
        ok: true,
        replay: {
          kind: f.kind,
          run,
          final: f.game.final,
          source: f.source,
          roster: f.roster ?? {},
        },
      };
}

/** Why a link without the game's teams and kickoff can't load a replay. Shown word for word. */
export const MISSING_SOURCE = [
  "This link doesn't say which game to load. Open Watch Replay from a finished NFL game's page.",
] as const;

export const FIXTURE_ID = "fixture";

export type ReplayLookup =
  | { status: "ready"; replay: Replay }
  | { status: "missing"; reasons: readonly string[] }
  | { status: "invalid"; errors: string[] };

/**
 * The bundled replay for a game id: only the labeled fixture. Real games load from nflverse
 * play-by-play through /api/simulator/replay (nflverse-replay.ts).
 */
export function replayFor(gameId: string): ReplayLookup {
  if (gameId !== FIXTURE_ID)
    return { status: "missing", reasons: MISSING_SOURCE };
  const r = parseReplay(fixture);
  return r.ok
    ? { status: "ready", replay: r.replay }
    : { status: "invalid", errors: r.errors };
}

"use client";
import Link from "next/link";
import { useIsAdmin } from "@/lib/use-admin";
import { FIXTURE_ID, replayFor } from "@/lib/game-sim/historical-replay";
import { seek } from "@/lib/game-sim/playback";
import SimulatorView from "./simulator-view";

/**
 * Watch Replay (NFL-REPLAY-01): one completed game, play by play, on the simulator's field and
 * controls. Admin-only like the simulator. A real game shows its replay only from a licensed,
 * source-backed play-by-play file. None is connected yet, so a real game shows what's missing.
 * The fixture (fictional teams) is the only playable game, and it is labeled as one everywhere.
 */
export default function HistoricalReplay({
  gameId,
  play,
  back,
}: {
  gameId: string;
  /** 0-based play to land on (from ?play=N). */
  play: number | null;
  /** The game hub to return to. */
  back: string | null;
}) {
  const admin = useIsAdmin();
  if (admin === null) return <p role="status">Checking access…</p>;
  if (!admin)
    return (
      <p className="notice">
        The game replay is an internal preview and isn’t open to members yet.
      </p>
    );
  const found = replayFor(gameId);
  return (
    <section className="replay" aria-label="Game replay">
      <div className="heading">
        <div>
          <span className="eyebrow">INTERNAL PREVIEW</span>
          <h1>Game replay</h1>
          <p>Follow a finished game play by play.</p>
        </div>
      </div>
      {back ? (
        <p className="replay-back">
          <Link href={back}>← Back to the game</Link>
        </p>
      ) : null}
      {found.status === "missing" ? (
        <div className="notice replay-missing" role="status">
          <strong>Play-by-play for this game isn’t available yet.</strong>
          <p>
            We only replay a game from a licensed, source-backed play-by-play
            record, and never fill in plays or stats. What’s missing:
          </p>
          <ul>
            {found.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <p>
            <Link href={`/simulator/replay/${FIXTURE_ID}`}>
              Preview the replay screen with a fixture
            </Link>{" "}
            (fictional teams, made-up plays).
          </p>
        </div>
      ) : found.status === "invalid" ? (
        <p role="alert">
          This replay failed its checks and can’t be shown: {found.errors[0]}
        </p>
      ) : (
        <>
          {found.replay.kind === "fixture" && (
            <p className="sim-demo-banner" role="note">
              <strong>Fixture, not a real game.</strong> Fictional teams and
              made-up plays, used to build and test this screen. No real NFL
              game, player or result is shown.
            </p>
          )}
          <SimulatorView
            run={found.replay.run}
            replay={{
              label:
                found.replay.kind === "fixture"
                  ? "FIXTURE · not a real game"
                  : "Historical replay",
              final: found.replay.final,
              source: found.replay.source,
            }}
            initial={
              play == null
                ? undefined
                : seek(play, found.replay.run.events.length)
            }
          />
        </>
      )}
    </section>
  );
}

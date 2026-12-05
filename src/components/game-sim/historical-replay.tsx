"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useReplayAccess } from "@/lib/use-replay-access";
import { supabase } from "@/lib/supabase";
import {
  FIXTURE_ID,
  MISSING_SOURCE,
  parseReplay,
  replayFor,
  type ReplayLookup,
} from "@/lib/game-sim/historical-replay";
import { seek } from "@/lib/game-sim/playback";
import SimulatorView from "./simulator-view";

type HubGame = { away: string; home: string; start: string };

/**
 * Watch Replay (REPLAY-001): one completed game, play by play, on the simulator's field and
 * controls, for members (owner, 2026-12-04). A real game loads from nflverse play-by-play through
 * the member replay route, and the screen credits nflverse (CC BY 4.0). If the game isn't
 * published yet or its plays fail the checks, the screen says so; nothing is filled in. The
 * fixture (fictional teams) stays available and is labeled as one everywhere.
 */
export default function HistoricalReplay({
  gameId,
  game,
  play,
  back,
}: {
  gameId: string;
  /** The hub game's teams and kickoff, which pick it in nflverse. */
  game: HubGame | null;
  /** 0-based play to land on (from ?play=N). */
  play: number | null;
  /** The game hub to return to. */
  back: string | null;
}) {
  const access = useReplayAccess();
  if (access === null) return <p role="status">Checking access…</p>;
  if (!access)
    return (
      <p className="notice">
        Game replays are for members.{" "}
        <Link href="/membership">See membership</Link>
      </p>
    );
  return (
    <section className="replay" aria-label="Game replay">
      <div className="heading">
        <div>
          <span className="eyebrow">MEMBERS</span>
          <h1>Game replay</h1>
          <p>Follow a finished game play by play.</p>
        </div>
      </div>
      {back ? (
        <p className="replay-back">
          <Link href={back}>{back.startsWith("/replays") ? "← All replays" : "← Back to the game"}</Link>
        </p>
      ) : null}
      {gameId === FIXTURE_ID ? (
        <ReplayBody found={replayFor(gameId)} play={play} />
      ) : game ? (
        <SourceReplay game={game} play={play} />
      ) : (
        <ReplayBody found={{ status: "missing", reasons: MISSING_SOURCE }} play={play} />
      )}
    </section>
  );
}

function SourceReplay({ game, play }: { game: HubGame; play: number | null }) {
  const [found, setFound] = useState<ReplayLookup | null>(null);
  const { away, home, start } = game;
  useEffect(() => {
    let live = true;
    (async () => {
      const done = (r: ReplayLookup) => live && setFound(r);
      try {
        const session = await supabase.auth.getSession();
        const token = session.data.session?.access_token;
        if (!token) return done({ status: "missing", reasons: ["Sign in again to load the replay."] });
        const res = await fetch(`/api/simulator/replay?${new URLSearchParams({ away, home, start })}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const body = await res.json().catch(() => null);
        if (!res.ok || !body) return done({ status: "missing", reasons: [body?.error ?? "The replay couldn’t be loaded."] });
        if (body.status === "ready") {
          // The browser checks the file again; the screen never trusts the route alone.
          const r = parseReplay(body.file);
          return done(r.ok ? { status: "ready", replay: r.replay } : { status: "invalid", errors: r.errors });
        }
        if (body.status === "invalid") return done({ status: "invalid", errors: body.errors ?? [] });
        return done({ status: "missing", reasons: body.reasons ?? [] });
      } catch {
        done({ status: "missing", reasons: ["The replay couldn’t be loaded. Check your connection and try again."] });
      }
    })();
    return () => {
      live = false;
    };
  }, [away, home, start]);
  if (!found) return <p role="status">Loading the play-by-play…</p>;
  return <ReplayBody found={found} play={play} />;
}

function ReplayBody({ found, play }: { found: ReplayLookup; play: number | null }) {
  if (found.status === "missing")
    return (
      <div className="notice replay-missing" role="status">
        <strong>Play-by-play for this game isn’t available yet.</strong>
        <p>
          We only replay a game from its recorded play-by-play, and never fill
          in plays or stats.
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
    );
  if (found.status === "invalid")
    return (
      <p role="alert">
        This replay failed its checks and can’t be shown: {found.errors[0]}
      </p>
    );
  const { replay } = found;
  return (
    <>
      {replay.kind === "fixture" && (
        <p className="sim-demo-banner" role="note">
          <strong>Fixture, not a real game.</strong> Fictional teams and made-up
          plays, used to build and test this screen. No real NFL game, player or
          result is shown.
        </p>
      )}
      <SimulatorView
        run={replay.run}
        replay={{
          label: replay.kind === "fixture" ? "FIXTURE · not a real game" : "Historical replay",
          final: replay.final,
          source: replay.source,
          roster: replay.roster,
        }}
        initial={play == null ? undefined : seek(play, replay.run.events.length)}
      />
    </>
  );
}

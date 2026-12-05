"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { useReplayAccess } from "@/lib/use-replay-access";
import { parseNbaReplay, type NbaReplay } from "@/lib/game-sim/nba-replay";
import { seek } from "@/lib/game-sim/playback";
import NbaReplayView from "./nba-replay-view";

type Found =
  | { status: "ready"; replay: NbaReplay }
  | { status: "missing"; reasons: string[] }
  | { status: "invalid"; errors: string[] };

/**
 * Watch Replay for a finished NBA game (REPLAY-003), for members. Loads the game's hoopR
 * play-by-play through the member route and checks it again here before showing anything.
 */
export default function NbaReplayScreen({
  gameId,
  start,
  play,
  back,
}: {
  /** ESPN's game id. */
  gameId: string;
  start: string | null;
  play: number | null;
  back: string | null;
}) {
  const access = useReplayAccess();
  const [found, setFound] = useState<Found | null>(null);
  useEffect(() => {
    if (!access) return;
    let live = true;
    const done = (f: Found) => live && setFound(f);
    (async () => {
      try {
        const session = await supabase.auth.getSession();
        const token = session.data.session?.access_token;
        if (!token) return done({ status: "missing", reasons: ["Sign in again to load the replay."] });
        const q = new URLSearchParams({ id: gameId, start: start ?? new Date().toISOString() });
        const res = await fetch(`/api/simulator/replay/nba?${q}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const body = await res.json().catch(() => null);
        if (!res.ok || !body) return done({ status: "missing", reasons: [body?.error ?? "The replay couldn’t be loaded."] });
        if (body.status === "ready") {
          const r = parseNbaReplay(body.file);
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
  }, [access, gameId, start]);

  if (access === null) return <p role="status">Checking access…</p>;
  if (!access)
    return (
      <p className="notice">
        Game replays are for members. <Link href="/membership">See membership</Link>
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
      {!found ? (
        <p role="status">Loading the play-by-play…</p>
      ) : found.status === "missing" ? (
        <div className="notice replay-missing" role="status">
          <strong>Play-by-play for this game isn’t available yet.</strong>
          <p>We only replay a game from its recorded play-by-play, and never fill in plays or stats.</p>
          <ul>
            {found.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      ) : found.status === "invalid" ? (
        <p role="alert">This replay failed its checks and can’t be shown: {found.errors[0]}</p>
      ) : (
        <NbaReplayView
          replay={found.replay}
          initial={play == null ? undefined : seek(play, found.replay.events.length)}
        />
      )}
    </section>
  );
}

"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PlayCircle } from "lucide-react";
import { useIsAdmin } from "@/lib/use-admin";
import type { LiveSport } from "@/lib/live-scores";
import type { LiveSummary } from "@/lib/live-game";

/**
 * Watch Replay on a finished NFL game's hub (REPLAY-001). Admin-only while the replay is an
 * internal preview, like the simulator it reuses. The replay page loads the game's nflverse
 * play-by-play, and says plainly when it isn't published yet.
 */
export default function WatchReplay({
  sport,
  gameId,
  game,
  state,
}: {
  sport: LiveSport;
  gameId: string;
  /** Teams and kickoff pick the game in nflverse's play-by-play. */
  game: { away: string; home: string; start: string };
  state: LiveSummary["state"] | undefined;
}) {
  // The admin check runs only for a finished NFL game.
  if (sport !== "nfl" || state !== "post") return null;
  return <AdminReplayLink gameId={gameId} game={game} />;
}

function AdminReplayLink({
  gameId,
  game,
}: {
  gameId: string;
  game: { away: string; home: string; start: string };
}) {
  const admin = useIsAdmin();
  const from = usePathname() ?? "";
  if (!admin) return null;
  const q = new URLSearchParams(game);
  if (/^\/matchups\/[a-z0-9-]{1,80}$/.test(from)) q.set("from", from);
  return (
    <Link
      className="gh-replay"
      href={`/simulator/replay/${encodeURIComponent(gameId)}?${q}`}
    >
      <PlayCircle size={18} aria-hidden="true" /> Watch Replay
    </Link>
  );
}

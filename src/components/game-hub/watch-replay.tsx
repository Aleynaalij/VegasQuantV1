"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PlayCircle } from "lucide-react";
import { useIsAdmin } from "@/lib/use-admin";
import type { LiveSport } from "@/lib/live-scores";
import type { LiveSummary } from "@/lib/live-game";

/**
 * Watch Replay on a finished NFL game's hub (NFL-REPLAY-01). Admin-only while the replay is an
 * internal preview, like the simulator it reuses. The replay page says plainly when a game has no
 * licensed play-by-play yet.
 */
export default function WatchReplay({
  sport,
  gameId,
  state,
}: {
  sport: LiveSport;
  gameId: string;
  state: LiveSummary["state"] | undefined;
}) {
  // The admin check runs only for a finished NFL game.
  if (sport !== "nfl" || state !== "post") return null;
  return <AdminReplayLink gameId={gameId} />;
}

function AdminReplayLink({ gameId }: { gameId: string }) {
  const admin = useIsAdmin();
  const from = usePathname() ?? "";
  if (!admin) return null;
  const q = /^\/matchups\/[a-z0-9-]{1,80}$/.test(from)
    ? `?from=${encodeURIComponent(from)}`
    : "";
  return (
    <Link
      className="gh-replay"
      href={`/simulator/replay/${encodeURIComponent(gameId)}${q}`}
    >
      <PlayCircle size={18} aria-hidden="true" /> Watch Replay
    </Link>
  );
}

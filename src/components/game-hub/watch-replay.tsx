"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PlayCircle } from "lucide-react";
import { useReplayAccess } from "@/lib/use-replay-access";
import { BACK } from "@/lib/replay-links";
import type { LiveSport } from "@/lib/live-scores";
import type { LiveSummary } from "@/lib/live-game";

/**
 * Watch Replay on a finished NFL or NBA game's hub (REPLAY-002/003), for members (owner,
 * 2026-12-04: "make it for the users"). Non-members don't see the button. The replay page loads the game's nflverse
 * play-by-play, and says plainly when it isn't published yet.
 */

type HubGame = { away: string; home: string; start: string; providerId?: string | null };

export default function WatchReplay({
  sport,
  gameId,
  game,
  state,
}: {
  sport: LiveSport;
  gameId: string;
  /** Teams and kickoff pick an NFL game in nflverse; an NBA game is found by its ESPN id. */
  game: HubGame;
  state: LiveSummary["state"] | undefined;
}) {
  // The access check runs only for a finished NFL or NBA game.
  if (state !== "post") return null;
  if (sport === "nfl") return <ReplayLink href={`/simulator/replay/${encodeURIComponent(gameId)}`} q={{ away: game.away, home: game.home, start: game.start }} />;
  if (sport === "nba" && game.providerId && /^\d{6,12}$/.test(game.providerId))
    return <ReplayLink href={`/simulator/replay/nba/${game.providerId}`} q={{ start: game.start }} />;
  return null;
}

function ReplayLink({ href, q }: { href: string; q: Record<string, string> }) {
  const access = useReplayAccess();
  const from = usePathname() ?? "";
  if (!access) return null;
  const params = new URLSearchParams(q);
  if (BACK.test(from)) params.set("from", from);
  return (
    <Link className="gh-replay" href={`${href}?${params}`}>
      <PlayCircle size={18} aria-hidden="true" /> Watch Replay
    </Link>
  );
}

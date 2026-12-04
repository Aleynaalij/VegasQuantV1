"use client";
import "./replays-entry.css";
import Link from "next/link";
import { PlayCircle } from "lucide-react";
import { useReplayAccess } from "@/lib/use-replay-access";

/** The way into Game Replays from a sport's Home (REPLAY-004). Members only; others see nothing. */
export default function ReplaysEntry({ sport }: { sport: "nfl" | "nba" }) {
  const access = useReplayAccess();
  if (!access) return null;
  return (
    <Link className="replays-entry" href={`/replays?sport=${sport}`}>
      <PlayCircle size={22} aria-hidden="true" />
      <span>
        <b>Game replays</b>
        <small>Rewatch any finished {sport === "nfl" ? "NFL" : "NBA"} game, play by play</small>
      </span>
      <span aria-hidden="true">›</span>
    </Link>
  );
}

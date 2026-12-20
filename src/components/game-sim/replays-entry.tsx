"use client";
import "./replays-entry.css";
import Link from "next/link";
import { PlayCircle } from "lucide-react";
import { useReplayAccess } from "@/lib/use-replay-access";

/** The way into Game Replays from a sport's Home (REPLAY-004). Show the access requirement before entry. */
export default function ReplaysEntry({ sport }: { sport: "nfl" | "nba" }) {
  const access = useReplayAccess();
  if (access === null) return <p className="replay-access" role="status">Checking replay access…</p>;
  if (!access)
    return (
      <p className="notice replay-access">
        Game replays are for members.{" "}
        <Link href="/membership">Sign in or check membership →</Link>
      </p>
    );
  return (
    <Link className="replays-entry" href={`/replays?sport=${sport}`}>
      <PlayCircle size={22} aria-hidden="true" />
      <span>
        <b>Game replays</b>
        <small>
          Rewatch any finished {sport === "nfl" ? "NFL" : "NBA"} game, play by
          play
        </small>
      </span>
      <span aria-hidden="true">›</span>
    </Link>
  );
}

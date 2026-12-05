import "./replays.css";
import type { Metadata } from "next";
import { Shell } from "@/components/ui";
import ReplaysHub from "@/components/game-sim/replays-hub";

export const metadata: Metadata = {
  title: "Game replays | Vegas Quant",
  robots: { index: false, follow: false },
};

export default async function ReplaysPage({ searchParams }: { searchParams: Promise<{ sport?: string }> }) {
  const { sport } = await searchParams;
  return (
    <Shell active="replays" sport={sport === "nba" ? "nba" : undefined}>
      <ReplaysHub initial={sport === "nba" ? "nba" : "nfl"} />
    </Shell>
  );
}

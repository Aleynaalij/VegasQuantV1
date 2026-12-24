"use client";
import dynamic from "next/dynamic";
import type { PropSport } from "@/lib/lay-slip";
import SectionBoundary from "../section-boundary";

// Player research lives in the sport desk instead of its own page.
const Research = dynamic(() => import("./research-desk-shell"), {
  loading: () => <p role="status">Opening player research…</p>,
});

const names: Record<PropSport, string> = {
  nfl: "NFL",
  nba: "NBA",
  nhl: "NHL",
  soccer: "Soccer",
};

/** Player research inside a sport desk; scoped to `game` when one is selected. */
export default function DeskResearchSection({
  sport = "nfl",
  game,
}: {
  sport?: PropSport;
  game?: { id: string; label: string };
}) {
  return (
    <SectionBoundary name={names[sport] + " player research"}>
      <Research sport={sport} embedded game={game} />
    </SectionBoundary>
  );
}

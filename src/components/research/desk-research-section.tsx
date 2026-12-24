"use client";
import dynamic from "next/dynamic";
import SectionBoundary from "../section-boundary";

// Player research lives in the sport desk instead of its own page.
const Research = dynamic(() => import("./research-desk-shell"), {
  loading: () => <p role="status">Opening player research…</p>,
});

/** NFL player research inside the desk; scoped to `game` when one is selected. */
export default function DeskResearchSection({
  game,
}: {
  game?: { id: string; label: string };
}) {
  return (
    <SectionBoundary name="NFL player research">
      <Research sport="nfl" embedded game={game} />
    </SectionBoundary>
  );
}

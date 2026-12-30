"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";

const names = { nfl: "NFL", nhl: "NHL", soccer: "Soccer" } as const;

/**
 * Where player research sits on a desk for visitors without research access. Old research links
 * (/<sport>/research) land on #<sport>-research; members get the research itself, everyone else
 * gets this note at the same spot instead of a fragment that points at nothing.
 */
export default function ResearchMembersNote({ sport }: { sport: keyof typeof names }) {
  const ref = useRef<HTMLElement>(null);
  const id = sport + "-research";
  useEffect(() => {
    // The desk renders after load, so the browser's own jump to the fragment has already missed.
    if (location.hash === "#" + id) ref.current?.scrollIntoView({ block: "start" });
  }, [id]);
  return (
    <section
      ref={ref}
      id={id}
      className="research-members-note"
      aria-labelledby={id + "-title"}
    >
      <h2 id={id + "-title"}>{names[sport]} player research</h2>
      <p>
        {sport === "soccer" ? "Player research is part of membership. Fixtures, live scores and available match pages are public; model reports and sportsbook prices require membership." :
          "Player research is part of membership. Tonight’s games, lines and reports on this desk stay open to everyone."}
      </p>
      <Link prefetch={false} className="vq-btn ghost" href="/membership">
        See membership
      </Link>
    </section>
  );
}

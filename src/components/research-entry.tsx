"use client";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { researchOnDesk } from "@/lib/desk-research-route";
const LegacyResearch = dynamic(() => import("./research-feed"));
/** URL fragments are invisible to the server; retain older #release links before redirecting. */
export default function ResearchEntry() {
  const params = useSearchParams(),
    router = useRouter();
  const [legacy, setLegacy] = useState(false);
  useEffect(() => {
    if (/^#release-[\w-]+$/.test(window.location.hash)) setLegacy(true);
    else {
      // The research lounge was folded into the sport desks (Mike, Dec 25: one page per sport).
      const sport = params.get("sport");
      router.replace(
        sport === "nba" || sport === "nhl" || sport === "soccer"
          ? researchOnDesk(sport, {})
          : researchOnDesk("nfl", {}),
      );
    }
  }, [params, router]);
  return legacy ? <LegacyResearch /> : <p role="status">Opening research…</p>;
}

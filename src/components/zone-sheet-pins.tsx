"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { PublicationPost } from "@/lib/zone-publication-card";
import { todaysSheetPins, type SheetPin } from "@/lib/zone-sheet-pins";
import "./zone-sheet-pins.css";

/** Today's NBA matchup cheat sheets from the verified Dealer feed, pinned above the Zone feed. */
export default function ZoneSheetPins({ uid }: { uid: string | null }) {
  const [pins, setPins] = useState<SheetPin[]>([]);

  useEffect(() => {
    if (!uid) return;
    let live = true;
    // Same cadence as the feed (focus + every minute), so sheets posted while the Zone is open
    // appear here too, and the Eastern-day filter is reapplied after midnight.
    const load = () =>
      supabase
        .rpc("community_dealer_feed", { p_sport: "nba", p_limit: 60 })
        .then(({ data, error }) => {
          if (!live) return;
          setPins(
            error ? [] : todaysSheetPins((data || []) as PublicationPost[]),
          );
        });
    void load();
    window.addEventListener("focus", load);
    const timer = setInterval(load, 60000);
    return () => {
      live = false;
      window.removeEventListener("focus", load);
      clearInterval(timer);
    };
  }, [uid]);

  if (!pins.length) return null;
  return (
    <section className="zone-sheet-pins" aria-label="Today's NBA cheat sheets">
      <h2>
        <span aria-hidden="true">📌</span> Today&apos;s NBA cheat sheets
      </h2>
      <ul>
        {pins.map((pin) => (
          <li key={pin.id}>
            <Link href={`/nba/matchup-sheet/${pin.id}`}>
              <strong>{pin.matchup}</strong>
              {pin.tip && <span>{pin.tip}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

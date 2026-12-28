"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { PublicationPost } from "@/lib/zone-publication-card";
import { todaysResearchPins, type ResearchPin, type ZonePinSport } from "@/lib/zone-sheet-pins";
import "./zone-sheet-pins.css";

/** Today's verified research cards for this member and sport; null until read (or signed out). */
export function useResearchPins(uid: string | null, sport: ZonePinSport): ResearchPin[] | null {
  const [snapshot, setSnapshot] = useState<{ uid: string; sport: ZonePinSport; pins: ResearchPin[] } | null>(null);
  useEffect(() => {
    if (!uid) return;
    let live = true;
    let request = 0;
    const read = async (p_sport: "nba" | "nhl") => {
      try {
        const { data, error } = await supabase.rpc("community_dealer_feed", { p_sport, p_limit: 60 });
        return error ? [] : ((data || []) as PublicationPost[]);
      } catch {
        return [];
      }
    };
    const load = async () => {
      const current = ++request;
      const [nba, nhl] = await Promise.all([
        sport === "nhl" ? [] : read("nba"),
        sport === "nba" ? [] : read("nhl"),
      ]);
      if (live && current === request) {
        setSnapshot({ uid, sport, pins: todaysResearchPins(nba, nhl, sport) });
      }
    };
    void load();
    window.addEventListener("focus", load);
    const timer = setInterval(load, 60000);
    return () => {
      live = false;
      window.removeEventListener("focus", load);
      clearInterval(timer);
    };
  }, [uid, sport]);

  return uid && snapshot?.uid === uid && snapshot.sport === sport ? snapshot.pins : null;
}

export default function ZoneSheetPins({ uid, sport }: { uid: string | null; sport: ZonePinSport }) {
  const pins = useResearchPins(uid, sport);
  if (!pins?.length) return null;
  return (
    <section className="zone-sheet-pins" aria-label="Pinned research">
      <h2>Pinned research</h2>
      <ul data-no-tab-swipe>
        {pins.map((pin) => (
          <li key={pin.href}>
            <Link prefetch={false} href={pin.href}>
              <strong>{pin.label}</strong>
              <span>{pin.detail}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

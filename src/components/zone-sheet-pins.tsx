"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { PublicationPost } from "@/lib/zone-publication-card";
import { researchPinsReadState, type ResearchPinsState, type ResearchPin, type ZonePinSport } from "@/lib/zone-sheet-pins";
import "./zone-sheet-pins.css";

const pending: ResearchPinsState = { status: "loading", pins: [] };

/** Today's verified cards, with a distinct failure state and account-scoped snapshot. */
export function useResearchPinsState(uid: string | null, sport: ZonePinSport): ResearchPinsState {
  const [snapshot, setSnapshot] = useState<{ uid: string; sport: ZonePinSport; value: ResearchPinsState } | null>(null);
  useEffect(() => {
    if (!uid) {
      setSnapshot(null);
      return;
    }
    let live = true;
    let request = 0;
    const read = async (p_sport: "nba" | "nhl"): Promise<PublicationPost[] | null> => {
      try {
        const { data, error } = await supabase.rpc("community_dealer_feed", { p_sport, p_limit: 60 });
        return error || !Array.isArray(data) ? null : data as PublicationPost[];
      } catch {
        return null;
      }
    };
    const load = async () => {
      const current = ++request;
      const [nba, nhl] = await Promise.all([
        sport === "nhl" ? [] : read("nba"),
        sport === "nba" ? [] : read("nhl"),
      ]);
      if (live && current === request) {
        setSnapshot({ uid, sport, value: researchPinsReadState(nba, nhl, sport) });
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

  return uid && snapshot?.uid === uid && snapshot.sport === sport ? snapshot.value : pending;
}

/** Legacy pinned strip still receives only available pins (no second read). */
export function useResearchPins(uid: string | null, sport: ZonePinSport): ResearchPin[] | null {
  const state = useResearchPinsState(uid, sport);
  return state.status === "loading" ? null : state.pins;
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

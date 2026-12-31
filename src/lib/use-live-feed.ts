"use client";
import { useEffect, useState } from "react";
import type { LiveGame, ScoreSport } from "./live-scores";

/**
 * The /api/live scoreboard for one sport, re-read every 30 seconds while the page is visible and
 * on focus, like the Live now strip. null while loading, when the feed is off, or after a failed
 * read, so callers fall back to their stored data instead of keeping an old answer.
 */
export function useLiveFeed(sport: ScoreSport): LiveGame[] | null {
  const [games, setGames] = useState<LiveGame[] | null>(null);
  useEffect(() => {
    let live = true;
    async function load() {
      try {
        const r = await fetch(`/api/live?sport=${sport}`);
        const d = await r.json();
        if (!live) return;
        setGames(r.ok && !d.disabled && Array.isArray(d.games) ? (d.games as LiveGame[]) : null);
      } catch {
        if (live) setGames(null);
      }
    }
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 30000);
    const focus = () => void load();
    window.addEventListener("focus", focus);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("focus", focus);
    };
  }, [sport]);
  return games;
}

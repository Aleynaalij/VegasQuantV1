"use client";
/**
 * FanDuel shots-on-goal lines for the NHL player cards, read from the member board every two
 * minutes (no provider credits: it reads what the scheduled pull already stored). Cleared when the
 * signed-in account changes so one account's board never shows under another.
 */
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import { nhlSogLines } from "@/lib/nhl-sog-lines";
import type { SportPage } from "@/lib/sport-contract";

const REFRESH_MS = 2 * 60_000;

export function useNhlSogLines(enabled: boolean, now: number) {
  const [page, setPage] = useState<SportPage | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let version = 0;
    const read = async () => {
      const requested = ++version;
      try {
        const r = await supabase.rpc("sports_home", {
          p_sport: "nhl",
          p_days: 2,
        });
        if (!live || requested !== version) return;
        // A failed read drops the lines rather than keep showing ones that may have moved.
        setPage(
          !r.error && r.data?.version === 1 && r.data.sport === "nhl"
            ? (r.data as SportPage)
            : null,
        );
      } catch {
        if (live && requested === version) setPage(null);
      }
    };
    void read();
    const poll = window.setInterval(() => void read(), REFRESH_MS);
    const stop = onUserChange(() => {
      version++;
      setPage(null);
      void read();
    });
    return () => {
      live = false;
      window.clearInterval(poll);
      stop();
    };
  }, [enabled]);
  return useMemo(
    () => nhlSogLines(enabled ? page : null, now),
    [enabled, page, now],
  );
}

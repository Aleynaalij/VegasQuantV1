"use client";
/**
 * FanDuel shots-on-goal lines for the NHL player cards, read from the member board every two
 * minutes (no provider credits: it reads what the scheduled pull already stored). On an account
 * change the lines clear at once and are read again after the auth callback (memberRead).
 */
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import { memberRead } from "@/lib/member-read";
import { nhlSogLines } from "@/lib/nhl-sog-lines";
import type { SportPage } from "@/lib/sport-contract";

const REFRESH_MS = 2 * 60_000;

export function useNhlSogLines(enabled: boolean, now: number) {
  const [page, setPage] = useState<SportPage | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const reader = memberRead<SportPage>({
      read: async () => {
        const r = await supabase.rpc("sports_home", {
          p_sport: "nhl",
          p_days: 2,
        });
        // A failed read drops the lines rather than keep showing ones that may have moved.
        return !r.error && r.data?.version === 1 && r.data.sport === "nhl"
          ? (r.data as SportPage)
          : null;
      },
      apply: setPage,
      subscribe: onUserChange,
    });
    const poll = window.setInterval(reader.refresh, REFRESH_MS);
    return () => {
      window.clearInterval(poll);
      reader.stop();
    };
  }, [enabled]);
  return useMemo(
    () => nhlSogLines(enabled ? page : null, now),
    [enabled, page, now],
  );
}

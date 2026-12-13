"use client";
/**
 * FanDuel shots-on-goal lines for the NHL player cards and the desk's Shots on goal tab, read from
 * the member board every two minutes (no provider credits: it reads what the scheduled pull
 * already stored). On an account change the lines clear at once and are read again after the auth
 * callback (memberRead).
 */
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import { memberRead } from "@/lib/member-read";
import { nhlSogLines } from "@/lib/nhl-sog-lines";
import type { SportPage } from "@/lib/sport-contract";

const REFRESH_MS = 2 * 60_000;

/** `page` null after a failed read; the whole value null while the first read (or a re-read after
 * an account change) is pending. */
export type NhlSogRead = { page: SportPage | null } | null;

export function useNhlSogPage(enabled: boolean): NhlSogRead {
  const [read, setRead] = useState<NhlSogRead>(null);
  useEffect(() => {
    if (!enabled) return;
    const reader = memberRead<{ page: SportPage | null }>({
      read: async () => {
        // A failed read drops the lines rather than keep showing ones that may have moved.
        try {
          const r = await supabase.rpc("sports_home", {
            p_sport: "nhl",
            p_days: 2,
          });
          return {
            page:
              !r.error && r.data?.version === 1 && r.data.sport === "nhl"
                ? (r.data as SportPage)
                : null,
          };
        } catch {
          return { page: null };
        }
      },
      apply: setRead,
      subscribe: onUserChange,
    });
    const poll = window.setInterval(reader.refresh, REFRESH_MS);
    return () => {
      window.clearInterval(poll);
      reader.stop();
    };
  }, [enabled]);
  return enabled ? read : null;
}

export function useNhlSogLines(enabled: boolean, now: number) {
  const read = useNhlSogPage(enabled);
  const page = read?.page ?? null;
  return useMemo(() => nhlSogLines(page, now), [page, now]);
}

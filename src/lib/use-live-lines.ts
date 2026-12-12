"use client";
/**
 * In-game lines for the live board: each live game's latest book prices from live_quotes, every
 * 20 seconds while the tab is visible. Members only (the table's own policy enforces it too);
 * everyone else gets state "members" and no rows.
 */
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import { LIVE_MAX_AGE, type LiveQuoteRow } from "@/lib/live-lines";

export type LiveLinesState = "idle" | "loading" | "ready" | "members" | "error";

export function useLiveLines(sport: string, ids: string[]) {
  const key = [...new Set(ids)].sort().join(",");
  const [rows, setRows] = useState<LiveQuoteRow[]>([]);
  const [state, setState] = useState<LiveLinesState>("idle");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!key) {
      setRows([]);
      setState("idle");
      return;
    }
    let live = true;
    let seq = 0;
    async function load() {
      const mine = ++seq;
      try {
        const access = await supabase.rpc("membership_status");
        if (!live || mine !== seq) return;
        if (access.error || access.data?.allowed !== true) {
          setRows([]);
          setState(access.error ? "error" : "members");
          return;
        }
        const r = await supabase
          .from("live_quotes")
          .select(
            "game_id,book,market,outcomes,prev_outcomes,suspended,observed_at,changed_at",
          )
          .eq("sport", sport)
          .in("game_id", key.split(","))
          .gte(
            "observed_at",
            new Date(Date.now() - LIVE_MAX_AGE).toISOString(),
          );
        if (!live || mine !== seq) return;
        if (r.error) throw r.error;
        setRows((r.data || []) as LiveQuoteRow[]);
        setState("ready");
      } catch {
        if (live && mine === seq) setState("error");
      }
      if (live) setTick(Date.now());
    }
    setState((s) => (s === "ready" ? s : "loading"));
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 20000);
    const stop = onUserChange(() => {
      setRows([]);
      setState("loading");
      setTimeout(() => void load(), 0);
    });
    return () => {
      live = false;
      clearInterval(timer);
      stop();
    };
  }, [sport, key]);
  return { rows, state, at: tick };
}

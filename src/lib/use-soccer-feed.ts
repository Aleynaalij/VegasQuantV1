"use client";
/**
 * The Premier League reads shared by the soccer desk and Home's soccer rail: sports_home (fixtures,
 * the member check and FanDuel's match lines), then, for members' upcoming matches only, the other
 * books' match lines and player props from sports_book_quotes. Refreshed every minute and when the
 * tab returns; an account switch clears everything before the next viewer's read.
 */
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { createHomeReadGate } from "@/lib/home3-read-gate";
import { onUserChange } from "@/lib/auth-user";
import type { SportPage } from "@/lib/sport-contract";
import { COMBINED_MAX_AGE, type QuoteRow } from "@/lib/best-price";
import {
  LINE_MARKETS,
  LINES_MAX_AGE,
  matchState,
  PROP_MARKETS,
  PROPS_MAX_AGE,
} from "@/lib/soccer-desk";

export type PropState = "loading" | "ready" | "error";

export function useSoccerFeed() {
  const [page, setPage] = useState<SportPage | null>(null),
    [error, setError] = useState(false),
    [now, setNow] = useState(Date.now),
    [retry, setRetry] = useState(0),
    [quotes, setQuotes] = useState<QuoteRow[]>([]),
    [lines, setLines] = useState<QuoteRow[]>([]),
    [propState, setPropState] = useState<PropState>("loading");
  useEffect(() => {
    const gate = createHomeReadGate();
    function clear() {
      setPage(null);
      setQuotes([]);
      setLines([]);
      setPropState("loading");
      setError(false);
    }
    const read = (markets: readonly string[], ids: string[], maxAge: number) =>
      supabase
        .from("sports_book_quotes")
        .select("game_id,observed_at,payload")
        .in("game_id", ids)
        .in("market", markets as string[])
        .gte("observed_at", new Date(Date.now() - maxAge).toISOString())
        // Keep frequent combined snapshots from crowding out the slower prop markets.
        .or(`market.neq.goal_or_assist,observed_at.gte.${new Date(Date.now() - COMBINED_MAX_AGE).toISOString()}`)
        .order("observed_at", { ascending: false })
        .limit(1000);
    async function load(current: () => boolean) {
      if (!current()) return;
      setNow(Date.now());
      try {
        const r = await supabase.rpc("sports_home", {
          p_sport: "soccer",
          p_days: 10,
        });
        if (!current()) return;
        const data = r.data as SportPage;
        if (r.error || data?.version !== 1 || data.sport !== "soccer" ||
            typeof data.access !== "boolean" || !Array.isArray(data.games) ||
            !Array.isArray(data.markets)) throw new Error("Invalid soccer schedule");
        setError(false);
        setNow(Date.now());
        setPage(data);
        const ids = data.access
          ? data.games
              .filter((g) => !g.start_time_tbd && matchState(g, Date.now()) === "upcoming")
              .map((g) => g.id)
          : [];
        if (!ids.length) {
          setQuotes([]);
          setLines([]);
          setPropState("ready");
          return;
        }
        const [p, l] = await Promise.allSettled([
          read(PROP_MARKETS, ids, PROPS_MAX_AGE),
          read(LINE_MARKETS, ids, LINES_MAX_AGE),
        ]);
        if (!current()) return;
        setNow(Date.now());
        // Match lines fall back to FanDuel's own snapshot when the other books cannot load.
        setLines(
          l.status === "fulfilled" && !l.value.error && Array.isArray(l.value.data)
            ? (l.value.data as QuoteRow[])
            : [],
        );
        if (p.status === "fulfilled" && !p.value.error && Array.isArray(p.value.data)) {
          setQuotes(p.value.data as QuoteRow[]);
          setPropState("ready");
        } else {
          setQuotes([]);
          setPropState("error");
        }
      } catch {
        if (!current()) return;
        clear();
        setError(true);
      }
    }
    const refresh = () => void load(gate.begin());
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const stop = onUserChange(() => {
      const current = gate.begin();
      clear();
      // Release the auth notification lock before issuing another SDK request.
      setTimeout(() => void load(current), 0);
    });
    refresh();
    const timer = setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      gate.stop();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      stop();
    };
  }, [retry]);
  // Close pregame offers at kickoff, and drop quotes as they age out, even when a refresh is slow.
  useEffect(() => {
    if (!page) return;
    const deadlines = [
      ...page.games.map((g) => Date.parse(g.start_time)),
      ...page.markets.map((m) => Date.parse(m.observed_at) + LINES_MAX_AGE + 1),
      ...quotes.map((q) => Date.parse(q.observed_at || "") + PROPS_MAX_AGE + 1),
      ...quotes.flatMap(q => q.payload?.market === "goal_or_assist"
        ? (q.payload.outcomes ?? []).map(o => Date.parse(o.provider_updated_at || "") + COMBINED_MAX_AGE + 1)
        : []),
      ...lines.map((q) => Date.parse(q.observed_at || "") + LINES_MAX_AGE + 1),
    ];
    const next = Math.min(...deadlines.filter((t) => t > now));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()));
    return () => clearTimeout(timer);
  }, [page, quotes, lines, now]);
  return {
    page,
    error,
    now,
    quotes,
    lines,
    propState,
    retry: () => setRetry((n) => n + 1),
  };
}

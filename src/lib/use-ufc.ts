"use client";
/**
 * The UFC desk's reads: the card from /api/ufc/card (ESPN, public), then, for members only, every
 * book's lines on the card's upcoming bouts from fight_quotes. The card refreshes every 30
 * seconds, the lines every minute and when the tab returns; an account switch clears the lines
 * before the next viewer's read.
 */
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import type { FightCard } from "@/lib/ufc-card";
import { FIGHT_QUOTES_MAX_AGE, type FightQuoteRow } from "@/lib/ufc-odds";

export type LinesState = "loading" | "ready" | "members" | "error";

export function useUfc() {
  const [card, setCard] = useState<FightCard | null>(null),
    [cardState, setCardState] = useState<
      "loading" | "ready" | "none" | "error"
    >("loading"),
    [quotes, setQuotes] = useState<FightQuoteRow[]>([]),
    [lines, setLines] = useState<LinesState>("loading"),
    [now, setNow] = useState(Date.now),
    [retry, setRetry] = useState(0);

  useEffect(() => {
    let live = true;
    let sequence = 0;
    let confirmed = 0;
    async function load() {
      const mine = ++sequence;
      try {
        const r = await fetch("/api/ufc/card", { cache: "no-store" });
        const body = await r.json();
        if (!live || sequence !== mine) return;
        if (!r.ok) throw new Error("unavailable");
        confirmed = Date.now();
        setCard(body.card ?? null);
        setCardState(body.card ? "ready" : "none");
      } catch {
        if (!live || sequence !== mine) return;
        if (Date.now() - confirmed < 90000) return;
        setCard(null);
        setCardState("error");
      }
    }
    void load();
    // Every 30 seconds while the page is in view, so a fight night reads live.
    const refresh = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", refresh);
    const t = setInterval(refresh, 30000);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", refresh);
      clearInterval(t);
    };
  }, [retry]);

  const ids =
    card?.bouts
      .filter((b) => b.state === "pre")
      .map((b) => b.id)
      .join() ?? "";
  useEffect(() => {
    let seq = 0;
    const bouts = ids ? ids.split(",") : [];
    async function load() {
      const mine = ++seq;
      setNow(Date.now());
      try {
        const access = await supabase.rpc("membership_status");
        if (mine !== seq) return;
        if (access.error || access.data?.allowed !== true) {
          setQuotes([]);
          setLines(access.error ? "error" : "members");
          return;
        }
        if (!bouts.length) {
          setQuotes([]);
          setLines("ready");
          return;
        }
        const r = await supabase
          .from("fight_quotes")
          .select("bout_id,book,market,observed_at,payload")
          .in("bout_id", bouts)
          .gte(
            "observed_at",
            new Date(Date.now() - FIGHT_QUOTES_MAX_AGE).toISOString(),
          )
          .order("observed_at", { ascending: false })
          .limit(2000);
        if (mine !== seq) return;
        if (r.error || !Array.isArray(r.data)) throw new Error("lines");
        setQuotes(r.data as FightQuoteRow[]);
        setLines("ready");
      } catch {
        if (mine !== seq) return;
        setQuotes([]);
        setLines("error");
      }
    }
    const onVisible = () =>
      document.visibilityState === "visible" && void load();
    const stop = onUserChange(() => {
      seq++;
      setQuotes([]);
      setLines("loading");
      setTimeout(() => void load(), 0);
    });
    void load();
    const t = setInterval(load, 60000);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      seq++;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
      stop();
    };
  }, [ids, retry]);

  return {
    card,
    cardState,
    quotes,
    lines,
    now,
    retry: () => setRetry((n) => n + 1),
  };
}

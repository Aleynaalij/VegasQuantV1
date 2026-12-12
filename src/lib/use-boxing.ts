"use client";
/**
 * The boxing desk's reads (Mike, Dec 12: "add live lines to boxing too"). Bouts come from
 * boxing_bouts (public: names, start time, live or not, collected from PropLine by boxing-sync);
 * members also get every book's pregame lines from fight_quotes. Bouts refresh every 30 seconds,
 * lines every minute and when the tab returns; an account switch clears the lines first.
 */
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import { FIGHT_QUOTES_MAX_AGE, type FightQuoteRow } from "@/lib/ufc-odds";
import type { LinesState } from "@/lib/use-ufc";
import { fighterIndex, type ApprovedFighter } from "@/lib/boxing-fighters";
import { boxingPricesAllowed, filterBoxingPrices, verifyBoxingBout } from "@/lib/boxing-bout-identity";

export type BoxingBout = {
  id: string;
  away: string;
  home: string;
  starts_at: string;
  live: boolean;
  seen_at: string;
};
/** A bout PropLine stopped listing this long ago is over or off; it leaves the desk. */
export const BOXING_SEEN_MAX_AGE = 45 * 60000;

/** The bouts to show: still listed, live ones first, then by start time. */
export function boxingBoard(bouts: BoxingBout[], now: number): BoxingBout[] {
  return bouts
    .filter(
      (b) =>
        /^[0-9]{1,12}$/.test(b.id) &&
        now - Date.parse(b.seen_at) <= BOXING_SEEN_MAX_AGE,
    )
    .flatMap((bout) => {
      const verified = verifyBoxingBout(bout);
      return verified ? [verified] : [];
    })
    .sort(
      (a, b) =>
        Number(b.live) - Number(a.live) ||
        Date.parse(a.starts_at) - Date.parse(b.starts_at) ||
        a.id.localeCompare(b.id),
    );
}

export function useBoxing() {
  const [bouts, setBouts] = useState<BoxingBout[]>([]),
    [state, setState] = useState<"loading" | "ready" | "error">("loading"),
    [quotes, setQuotes] = useState<FightQuoteRow[]>([]),
    [lines, setLines] = useState<LinesState>("loading"),
    [now, setNow] = useState(Date.now),
    [retry, setRetry] = useState(0),
    [fighters, setFighters] = useState<Map<string, ApprovedFighter>>(
      () => new Map(),
    );

  // Approved fighter profiles (public; Wikipedia records and Commons photos an admin has matched
  // to the right fighter). A failed read just leaves names and initials.
  useEffect(() => {
    let live = true;
    async function load() {
      const r = await supabase.rpc("boxing_fighters");
      if (live && !r.error) setFighters(fighterIndex(r.data));
    }
    void load().catch(() => undefined);
    const t = setInterval(() => void load().catch(() => undefined), 600000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [retry]);

  useEffect(() => {
    let live = true;
    async function load() {
      try {
        const r = await supabase
          .from("boxing_bouts")
          .select("id,away,home,starts_at,live,seen_at")
          .gte("starts_at", new Date(Date.now() - 12 * 3600000).toISOString())
          .order("starts_at")
          .limit(200);
        if (!live) return;
        if (r.error || !Array.isArray(r.data)) throw new Error("bouts");
        setNow(Date.now());
        setBouts(boxingBoard(r.data as BoxingBout[], Date.now()));
        setState("ready");
      } catch {
        if (live) setState((s) => (s === "ready" ? s : "error"));
      }
    }
    void load();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 30000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [retry]);

  const ids = bouts
    .filter((b) => !b.live && boxingPricesAllowed(b.id))
    .map((b) => b.id)
    .join();
  useEffect(() => {
    let seq = 0;
    const want = ids ? ids.split(",") : [];
    async function load() {
      const mine = ++seq;
      try {
        const access = await supabase.rpc("membership_status");
        if (mine !== seq) return;
        if (access.error || access.data?.allowed !== true) {
          setQuotes([]);
          setLines(access.error ? "error" : "members");
          return;
        }
        if (!want.length) {
          setQuotes([]);
          setLines("ready");
          return;
        }
        const r = await supabase
          .from("fight_quotes")
          .select("bout_id,book,market,observed_at,payload")
          .eq("sport", "boxing")
          .in("bout_id", want)
          .gte(
            "observed_at",
            new Date(Date.now() - FIGHT_QUOTES_MAX_AGE).toISOString(),
          )
          .order("observed_at", { ascending: false })
          .limit(2000);
        if (mine !== seq) return;
        if (r.error || !Array.isArray(r.data)) throw new Error("lines");
        setQuotes(filterBoxingPrices(r.data as FightQuoteRow[]));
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
    bouts,
    state,
    quotes,
    lines,
    now,
    fighters,
    retry: () => setRetry((n) => n + 1),
  };
}

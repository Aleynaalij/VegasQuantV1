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
/**
 * The schedule is older than this when the books' feed has not answered for a while (boxing-sync
 * refreshes at least every 20 minutes). The desk then keeps the last schedule it had, says when it
 * was checked, and does not present its prices as current (audit, Dec 12: a feed outage emptied
 * the whole desk, schedule included).
 */
export const BOXING_SEEN_MAX_AGE = 45 * 60000;
/** A fight that started this long ago without going live is over or off, even if the feed is down. */
const BOXING_PAST_START = 6 * 3600000;

/** When the schedule was last confirmed by the feed (the newest seen_at), or null. */
export function boxingCheckedAt(bouts: Pick<BoxingBout, "seen_at">[]): number | null {
  const t = bouts.map((b) => Date.parse(b.seen_at)).filter(Number.isFinite);
  return t.length ? Math.max(...t) : null;
}

/** True when the schedule has not been confirmed recently: the feed is behind or down. */
export function boxingStale(checkedAt: number | null, now: number): boolean {
  return checkedAt != null && (!Number.isFinite(checkedAt) || checkedAt > now || now - checkedAt >= BOXING_SEEN_MAX_AGE);
}

/**
 * The bouts to show, live first then by start time. Every successful sync stamps the bouts it
 * listed and deletes the rest, so a bout older than the newest stamp was dropped by the books (over
 * or off) and leaves. If the feed itself is down, the last schedule stays: a fight only leaves
 * once its start is well past.
 */
export function boxingBoard(bouts: BoxingBout[], now: number): BoxingBout[] {
  const valid = bouts.filter(b => Number.isFinite(Date.parse(b.starts_at)) && Date.parse(b.seen_at) <= now);
  const latest = boxingCheckedAt(valid) ?? now;
  return valid
    .map(b => b.live && boxingStale(Date.parse(b.seen_at), now) ? {...b, live: false} : b)
    .filter(
      (b) =>
        /^[0-9]{1,12}$/.test(b.id) &&
        latest - Date.parse(b.seen_at) <= 5 * 60000 &&
        (b.live || now - Date.parse(b.starts_at) <= BOXING_PAST_START),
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
  const [schedule, setBouts] = useState<BoxingBout[]>([]),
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
        setBouts((r.data as BoxingBout[]).filter(b => Date.parse(b.seen_at) <= Date.now()));
        setState("ready");
      } catch {
        if (live) setState((s) => (s === "ready" ? s : "error"));
      }
    }
    void load();
    const t = setInterval(() => {
      setNow(Date.now());
      if (document.visibilityState === "visible") void load();
    }, 30000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [retry]);

  // The clock must advance even when the feed fails or the tab was suspended.
  const checkedAt = boxingCheckedAt(schedule);
  const stale = boxingStale(checkedAt, now);
  const bouts = boxingBoard(schedule, now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const expiry = Math.min(...schedule.map(b => Date.parse(b.seen_at) + BOXING_SEEN_MAX_AGE).filter(t => t > now));
    const timer = Number.isFinite(expiry) ? setTimeout(tick, Math.max(0, expiry - Date.now())) : undefined;
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [schedule, now]);

  const ids = bouts
    .filter((b) => !stale && !b.live && Date.parse(b.starts_at) > now && boxingPricesAllowed(b))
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
        setQuotes(filterBoxingPrices(r.data as FightQuoteRow[], new Set(want)));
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
    // Prices are held while the schedule is stale: they come from the same feed.
    quotes: stale ? [] : filterBoxingPrices(quotes, new Set(bouts.filter((b) => boxingPricesAllowed(b)).map((b) => b.id))),
    lines,
    now,
    checkedAt,
    stale,
    fighters,
    retry: () => setRetry((n) => n + 1),
  };
}

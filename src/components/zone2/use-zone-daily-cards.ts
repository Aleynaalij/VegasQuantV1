"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { viewerAuth } from "@/lib/viewer-auth";
import { tonightWindow } from "@/lib/vq-tonight";
import { createDailyGate, dailyDay, dailyScope, scopedDaily } from "@/lib/zone-daily-state";
import type { Trivia, ThisOrThat } from "./zone-daily";

type Cards = { trivia: Trivia | null; poll: ThisOrThat | null };
const empty: Cards = { trivia: null, poll: null };
type Active = { scope: string; gate: ReturnType<typeof createDailyGate>; uid: string; day: string };
export function useZoneDailyCards(uid: string | null, accountEpoch: number) {
  const [now, setNow] = useState(() => Date.now());
  const day = dailyDay(now);
  const scope = dailyScope(uid, accountEpoch, day);
  const [snapshot, setSnapshot] = useState<{ scope: string; value: Cards } | null>(null);
  const active = useRef<Active | null>(null);

  // Update countdowns and re-scope at ET midnight (DST-safe), including after waking a tab.
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const interval = setInterval(tick, 30000);
    const midnight = setTimeout(tick, Math.max(1, tonightWindow(Date.now()).end - Date.now() + 10));
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(interval);
      clearTimeout(midnight);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [day]);

  useEffect(() => {
    if (!scope || !uid) { setSnapshot(null); return; }
    const gate = createDailyGate(() => active.current?.scope === scope && dailyDay(Date.now()) === day);
    const owner = { scope, uid, day, gate };
    active.current = owner;
    // Clear stale cache, even when the same account returns after another account.
    setSnapshot(null);
    const read = async () => {
      const accepts = gate.beginRead();
      if (!accepts) return;
      try {
        const session = await viewerAuth.getSession();
        if (!accepts()) return;
        if (session.error || session.data.session?.user.id !== uid) { setSnapshot({ scope, value: empty }); return; }
        const { data, error } = await supabase.rpc("zone_daily_cards");
        if (!accepts()) return;
        const verified = await viewerAuth.getSession();
        if (!accepts()) return;
        if (error || !data || verified.error || verified.data.session?.user.id !== uid) {
          setSnapshot({ scope, value: empty });
          return;
        }
        const cards = data as Cards;
        // Trivia's server ID is the ET publication day; never show a mismatched day on a skewed client.
        setSnapshot({ scope, value: { trivia: cards.trivia?.id === day ? cards.trivia : null, poll: cards.poll ?? null } });
      } catch {
        if (accepts()) setSnapshot({ scope, value: empty });
      }
    };
    void read();
    // This existing RPC may ensure/settle cards server-side. No new polling loop: mount/day/focus only.
    const wake = () => { if (!document.hidden) void read(); };
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      gate.close();
      if (active.current === owner) active.current = null;
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [scope, uid, day]);

  const mutate = useCallback(async <K extends keyof Cards>(
    key: K, id: string, operation: () => PromiseLike<{ data: unknown; error: unknown }>,
  ): Promise<NonNullable<Cards[K]>> => {
    const owner = active.current;
    if (!owner || owner.scope !== scope || !scope) throw new Error("Daily card changed");
    const write = owner.gate.beginWrite();
    if (!write) throw new Error("Daily card changed");
    try {
      const session = await viewerAuth.getSession();
      if (!write.live()) throw new Error("Daily account changed");
      if (session.error || session.data.session?.user.id !== owner.uid) {
        setSnapshot({ scope, value: empty });
        throw new Error("Daily account changed");
      }
      const { data, error } = await operation();
      if (!write.live() || error || !data || (data as { id?: unknown }).id !== id)
        throw new Error("Daily response is unavailable or belongs to an earlier card");
      const verified = await viewerAuth.getSession();
      if (!write.live()) throw new Error("Daily account changed");
      if (verified.error || verified.data.session?.user.id !== owner.uid) {
        setSnapshot({ scope, value: empty });
        throw new Error("Daily account changed");
      }
      const next = data as NonNullable<Cards[K]>;
      setSnapshot(previous => {
        if (previous?.scope !== scope || previous.value[key]?.id !== id) return previous;
        return { scope, value: { ...previous.value, [key]: next } };
      });
      return next;
    } finally {
      write.end();
    }
  }, [scope]);
  const answer = useCallback((id: string, choice: number) =>
    mutate("trivia", id, () => supabase.rpc("zone_trivia_answer", { p_day: id, p_choice: choice })), [mutate]);
  const vote = useCallback((id: string, option: string) =>
    mutate("poll", id, () => supabase.rpc("zone_poll_vote", { p_poll: id, p_option: option })), [mutate]);

  return { scope, now, value: scopedDaily(scope, snapshot, empty), answer, vote };
}

"use client";

import { useEffect, useState } from "react";
import { onUserChange } from "@/lib/auth-user";
import { moneylineRead, type MoneylineRead } from "@/lib/home-props";
import { supabase } from "@/lib/supabase";
import type { TonightGame } from "@/lib/vq-tonight";

export type Price = MoneylineRead["away"] & { observed: number; expiresAt: number };
type Quote = {
  game_id: string;
  observed_at: string;
  payload: {
    book: string;
    market: string;
    provider_updated_at?: string;
    outcomes?: { name: string; price: number }[];
  };
};

// Use the same stored, member-visible card faces as the NFL and NBA desks.
// Never fill in a missing side using a different snapshot or an older offer.
// Mike, Dec 29: the latest FanDuel price stays up until tip-off and changes when the line does.
// The window only bounds the query to this slate's snapshots.
export const BOARD_PRICE_WINDOW_MS = 48 * 3600000;
async function read(sport: "nfl" | "nba", games: TonightGame[]) {
  const now = Date.now();
  const ttl = BOARD_PRICE_WINDOW_MS;
  const ids = games
    .filter((g) => g.sport === sport && !g.tbd && Date.parse(g.start) > now)
    .map((g) => g.id);
  if (!ids.length) return [];
  const q = await supabase
    .from(sport === "nba" ? "nba_observations" : "source_observations")
    .select("game_id,observed_at,payload")
    .in("game_id", ids)
    .eq("kind", "odds")
    .eq("payload->>book", "FanDuel")
    .eq("payload->>market", "h2h")
    .gte("observed_at", new Date(now - ttl).toISOString())
    .lte("observed_at", new Date(now).toISOString())
    .order("observed_at", { ascending: false })
    .limit(400);
  if (q.error) return [];
  const rows = (q.data ?? []) as Quote[];
  return games
    .filter((g) => g.sport === sport)
    .flatMap((g) => {
      const latest = rows.find((r) => r.game_id === g.id);
      const payload = latest?.payload;
      const outcomes = payload?.outcomes;
      if (
        !latest ||
        payload?.book !== "FanDuel" ||
        payload.market !== "h2h" ||
        !Array.isArray(outcomes) ||
        !outcomes.every((o) => typeof o?.name === "string")
      )
        return [];
      const observed = Date.parse(
        (sport === "nfl" && payload.provider_updated_at) || latest.observed_at,
      );
      if (!(observed <= now && observed >= now - ttl)) return [];
      const pair = moneylineRead(outcomes, g.home, g.away);
      return pair
        ? [[sport + ":" + g.id, { ...pair.away, observed, expiresAt: Date.parse(g.start) }] as const]
        : [];
    });
}

export function useBoardPrices(games: TonightGame[], enabled: boolean) {
  const [quotes, setQuotes] = useState(new Map<string, Price>());
  useEffect(() => {
    setQuotes(new Map());
    if (!enabled) return;
    let generation = 0;
    let active = true;
    const clear = () => {
      active = false;
      generation++;
      setQuotes(new Map());
    };
    const unsubscribe = onUserChange(clear);
    async function load() {
      if (!active || document.hidden) return;
      const n = ++generation;
      try {
        const auth = await supabase.auth.getSession();
        if (!active || n !== generation) return;
        if (!auth.data.session || auth.error) {
          setQuotes(new Map());
          return;
        }
        const result = await Promise.all([
          read("nfl", games),
          read("nba", games),
        ]);
        if (active && n === generation) setQuotes(new Map(result.flat()));
      } catch {
        if (active && n === generation) setQuotes(new Map());
      }
    }
    void load();
    const timer = setInterval(load, 60000);
    document.addEventListener("visibilitychange", load);
    return () => {
      active = false;
      unsubscribe();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [games, enabled]);
  return quotes;
}

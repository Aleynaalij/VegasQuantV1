"use client";
// One shared lineup read per match: the lineup panel, the prop rows and the player cards all ask
// for the same ESPN event, so they share one fetch and one two-minute check until confirmed.
import { useEffect, useState } from "react";
import { lineupWindow, type Lineups } from "./soccer-lineups";

type Entry = {
  data: Lineups | null;
  failed: boolean;
  listeners: Set<() => void>;
  timer: number | null;
};
const store = new Map<string, Entry>();

async function load(event: string, e: Entry) {
  try {
    const r = await fetch(`/api/soccer/lineups?event=${event}`);
    if (!r.ok) throw new Error();
    e.data = (await r.json()) as Lineups;
    e.failed = false;
  } catch {
    e.failed = true;
  }
  if (e.data?.state === "confirmed" && e.timer !== null) {
    window.clearInterval(e.timer);
    e.timer = null;
  }
  e.listeners.forEach((f) => f());
}

/**
 * `now` is the caller's clock; without one the hook keeps its own, ticking every minute, so a
 * page opened hours before kickoff still starts asking once the two-hour window opens.
 */
export function useSoccerLineups(event: string, start: string, now?: number) {
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (now !== undefined) return;
    const id = window.setInterval(() => setClock(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [now]);
  const open = lineupWindow(start, now ?? clock) && /^\d{6,12}$/.test(event);
  const [, bump] = useState(0);
  useEffect(() => {
    if (!open) return;
    let e = store.get(event);
    if (!e) {
      e = { data: null, failed: false, listeners: new Set(), timer: null };
      store.set(event, e);
    }
    const entry = e;
    const ping = () => bump((n) => n + 1);
    entry.listeners.add(ping);
    if (entry.timer === null && entry.data?.state !== "confirmed") {
      void load(event, entry);
      entry.timer = window.setInterval(() => load(event, entry), 120_000);
    }
    return () => {
      entry.listeners.delete(ping);
      if (!entry.listeners.size && entry.timer !== null) {
        window.clearInterval(entry.timer);
        entry.timer = null;
      }
    };
  }, [event, open]);
  const e = open ? store.get(event) : undefined;
  return { open, data: e?.data ?? null, failed: e?.failed ?? false };
}

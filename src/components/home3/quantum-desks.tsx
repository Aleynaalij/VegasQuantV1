"use client";
/**
 * Quantum Terminal pieces of the podcast-first Home (Mike, Dec 30 mockups):
 * - the LIVE FEED pill in the header: how long ago the live scores were last read;
 * - "Quantum Desks // Live Activity": one chip per desk with what is on it right now.
 * Every number comes from reads Home or the desks already make: Tonight's Board rows, the boxing
 * board (boxing_bouts, public) and the UFC card route (ESPN, edge-cached). A chip without a real
 * count is left off rather than guessed.
 */
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { supabase } from "@/lib/supabase";
import { boxingBoard, type BoxingBout } from "@/lib/use-boxing";
import { SPORTS, liveSports, type Sport } from "@/lib/sports";
import type { BoardRow } from "@/lib/home3";
import ColorSportIcon from "./home-sport-mark";

/** Renders into a header slot the shell leaves for Home; nothing until it exists. */
export function HeaderSlot({ id, children }: { id: string; children: ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.getElementById(id)), [id]);
  return el ? createPortal(children, el) : null;
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

/** "LIVE FEED // 00:32": time since the live scores were last read. Hidden until one was. */
export function LiveFeedPill({ readAt }: { readAt: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (readAt == null || !Number.isFinite(readAt)) return null;
  const age = mmss(now - readAt);
  return (
    <HeaderSlot id="vq-feed-slot">
      <span className="vq-live-feed" role="img" aria-label={`Live scores read ${age} ago`}>
        <i aria-hidden="true" />
        LIVE FEED // {age}
      </span>
    </HeaderSlot>
  );
}

const ET_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
const ET_WEEKDAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" });

/** The boxing board count and the UFC card's date: one read each, refreshed every 5 minutes. */
function useFightDesks() {
  const [boxing, setBoxing] = useState<number | null>(null);
  const [ufc, setUfc] = useState<{ date: string; live: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    const load = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const r = await supabase
          .from("boxing_bouts")
          .select("id,away,home,starts_at,live,seen_at")
          .gte("starts_at", new Date(Date.now() - 12 * 3600000).toISOString())
          .order("starts_at")
          .limit(200);
        if (live && !r.error && Array.isArray(r.data)) {
          const now = Date.now();
          setBoxing(boxingBoard((r.data as BoxingBout[]).filter((b) => Date.parse(b.seen_at) <= now), now).length);
        }
      } catch {
        /* chip stays off */
      }
      try {
        const r = await fetch("/api/ufc/card", { cache: "no-store" });
        const body = r.ok ? await r.json() : null;
        const card = body?.card;
        if (!live || !r.ok) return;
        // A successful read with no card clears the chip, so an ended event never lingers.
        setUfc(
          card && typeof card.date === "string" && Number.isFinite(Date.parse(card.date))
            ? {
                date: card.date,
                live: Array.isArray(card.bouts) && card.bouts.some((b: { state?: string }) => b?.state === "in"),
              }
            : null,
        );
      } catch {
        /* chip stays off */
      }
    };
    void load();
    const t = setInterval(load, 5 * 60000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  return { boxing, ufc };
}

type Chip = { key: Sport | "ufc" | "boxing"; href: string; label: string; state: string; live: boolean };

export function QuantumDesks({ rows }: { rows: BoardRow[] }) {
  const { boxing, ufc } = useFightDesks();
  const today = ET_DAY.format(new Date());
  const team: Chip[] = liveSports().flatMap((s) => {
    const games = rows.filter((g) => g.sport === s);
    if (!games.length) return [];
    const liveNow = games.filter((g) => g.phase === "live").length;
    return [{
      key: s,
      href: SPORTS[s].home,
      label: SPORTS[s].label,
      state: liveNow ? `${liveNow} LIVE` : `${games.length} ${games.length === 1 ? "GAME" : "GAMES"}`,
      live: liveNow > 0,
    }];
  });
  const fights: Chip[] = [];
  if (ufc)
    fights.push({
      key: "ufc",
      href: "/ufc",
      label: "UFC",
      state: ufc.live ? "LIVE" : ET_DAY.format(new Date(ufc.date)) === today ? "FIGHT NIGHT" : ET_WEEKDAY.format(new Date(ufc.date)).toUpperCase(),
      live: ufc.live,
    });
  if (boxing)
    fights.push({ key: "boxing", href: "/boxing", label: "BOXING", state: `${boxing} ON BOARD`, live: false });
  // Live desks lead, then the fight desks, then the rest, as in the mockup.
  const chips = [...team.filter((c) => c.live), ...fights, ...team.filter((c) => !c.live)];
  if (!chips.length) return null;
  return (
    <nav className="qd" aria-label="Quantum desks, live activity">
      <p className="qd-title">QUANTUM DESKS // LIVE ACTIVITY</p>
      <ul className="qd-chips">
        {chips.map((c, i) => (
          <li key={c.key}>
            <Link href={c.href} className="qd-chip" data-desk={c.key} data-live={c.live || undefined}>
              {i === 0 && c.live ? <i className="qd-dot" aria-hidden="true" /> : null}
              <span className="qd-icon" aria-hidden="true">
                <ColorSportIcon sport={c.key} />
              </span>
              <b>{c.label.toUpperCase()}</b>
              <span> // {c.state}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

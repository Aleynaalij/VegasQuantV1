"use client";
import { useEffect, useState } from "react";

/**
 * Server-anchored clock: starts at the time the directory was read and counts on with the
 * monotonic performance clock, so a wrong device clock never flips a show to live or ended.
 * Re-syncs when the tab comes back into view. The first render uses `checkedAt`, matching the
 * server render (no hydration mismatch).
 */
export function useLiveClock(checkedAt: number, everyMs = 15_000): number {
  const [now, setNow] = useState(checkedAt);
  useEffect(() => {
    const base = performance.now();
    const sync = () => setNow(checkedAt + (performance.now() - base));
    sync();
    const timer = window.setInterval(sync, everyMs);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [checkedAt, everyMs]);
  return now;
}

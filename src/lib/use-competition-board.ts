"use client";
import { useEffect, useState } from "react";
import type { Board, Competition } from "./soccer-competitions";

export function useBoard(league: Competition, week: number) {
  const [board, setBoard] = useState<Board | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const control = new AbortController();
    let busy = false;
    async function refresh() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const res = await fetch(
          `/api/soccer/fixtures?league=${league}&week=${week}`,
          {
            signal: AbortSignal.any([
              control.signal,
              AbortSignal.timeout(12000),
            ]),
            cache: "no-store",
          },
        );
        if (!res.ok) throw Error();
        const data: Board = await res.json();
        if (
          data.league !== league ||
          !Array.isArray(data.games) ||
          data.days?.length !== 7 ||
          !Array.isArray(data.missing)
        )
          throw Error();
        if (!control.signal.aborted) {
          setBoard(data);
          setFailed(false);
        }
      } catch {
        if (!control.signal.aborted) {
          setBoard(null);
          setFailed(true);
        }
      } finally {
        busy = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, week === 0 ? 60000 : 3600000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      control.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [league, week, retry]);
  return { board, failed, retry, setRetry, setFailed };
}

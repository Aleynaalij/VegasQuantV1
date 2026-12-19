"use client";
/**
 * A non-Premier League competition's sportsbook prices for the matchday: competition_board
 * (members only; null for everyone else) every minute, cleared before the next viewer's read when
 * the account changes.
 */
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import { competitionMatches, type Binding } from "@/lib/competition-prices";
import type { Board } from "@/lib/soccer-competitions";
import type { PropState } from "@/lib/use-soccer-feed";

export function useCompetitionFeed(board: Board | null) {
  const league = board?.league ?? null;
  const [data, setData] = useState<Binding[] | null>(null);
  const [state, setState] = useState<PropState>("loading");
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!league) return;
    let seq = 0,
      alive = true;
    async function load() {
      const token = ++seq;
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!alive || seq !== token) return;
        if (!session) {
          setData(null);
          setState("ready");
          return;
        }
        const r = await supabase.rpc("competition_board", { l: league });
        if (!alive || seq !== token) return;
        if (r.error) throw Error();
        setNow(Date.now());
        setData(Array.isArray(r.data) ? (r.data as Binding[]) : null);
        setState("ready");
      } catch {
        // Keep the last read: quotes still age out on their own, and a member is not shown the
        // members-only prompt because one refresh failed.
        if (alive && seq === token) setState("error");
      }
    }
    const stop = onUserChange(() => {
      seq++;
      setData(null);
      setState("loading");
      // Release the auth notification lock before issuing another SDK request.
      setTimeout(() => void load(), 0);
    });
    const timer = setInterval(load, 60000);
    void load();
    return () => {
      alive = false;
      stop();
      clearInterval(timer);
    };
  }, [league]);
  // The clock runs on its own, so prices close at kickoff and quotes age out even while a
  // refresh keeps failing and the last read is kept.
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(tick);
  }, []);
  const { matches, rows } = useMemo(
    () =>
      board
        ? competitionMatches(board.league, board.games, data, now)
        : { matches: [], rows: [] },
    [board, data, now],
  );
  // competition_board answers members only: an array is the member check.
  return {
    matches,
    quotes: rows,
    lines: rows,
    access: data !== null,
    propState: state,
    now,
  };
}

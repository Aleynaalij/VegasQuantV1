"use client";
/**
 * Members' NHL goal scorer board for Home's rail: one read, refreshed every minute and when the
 * tab returns, with the board's own failure rule (a failed refresh hides every price). Signed-out
 * and non-member viewers get no read at all.
 */
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import {
  receiveScorerBoard,
  type ScorerBoardState,
  type ScorerRow,
} from "@/lib/nhl-scorers";

const EMPTY: ScorerBoardState = { rows: null, failed: false };
const REFRESH_MS = 60_000;

export function useNhlScorerBoard() {
  const viewer = useRef(0);
  const [memberVersion, setMemberVersion] = useState<number | null>(null);
  const member = memberVersion !== null;
  const [board, setBoard] = useState(EMPTY);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let live = true;
    const check = async (requested: number) => {
      if (!live || requested !== viewer.current) return;
      try {
        const a = await supabase.rpc("membership_status");
        if (!live || requested !== viewer.current) return;
        const allowed = !a.error && (a.data?.allowed === true || a.data?.admin === true);
        setMemberVersion(allowed ? requested : null);
      } catch {
        if (live && requested === viewer.current) setMemberVersion(null);
      }
    };
    void check(viewer.current);
    const stop = onUserChange(() => {
      const requested = ++viewer.current;
      setMemberVersion(null);
      setBoard(EMPTY);
      setTimeout(() => void check(requested), 0);
    });
    return () => {
      live = false;
      stop();
    };
  }, []);
  useEffect(() => {
    if (!member) return;
    let live = true;
    let pending = false;
    const refresh = async () => {
      if (pending || memberVersion !== viewer.current) return;
      pending = true;
      let received: ScorerRow[] | null = null;
      try {
        const r = await supabase.rpc("nhl_scorer_board", { p_hours: 36 });
        if (!r.error && Array.isArray(r.data)) received = r.data as ScorerRow[];
      } catch {
        // Covered by the failed state below.
      } finally {
        pending = false;
      }
      if (!live || memberVersion !== viewer.current) return;
      setNow(Date.now());
      setBoard((previous) => receiveScorerBoard(previous, received));
    };
    void refresh();
    const poll = window.setInterval(() => void refresh(), REFRESH_MS);
    // Re-render each minute too, so a price passing its cutoff turns "recorded" without a read.
    const tick = window.setInterval(() => setNow(Date.now()), REFRESH_MS / 2);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      window.clearInterval(poll);
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [member, memberVersion]);
  return { member, ...board, now };
}

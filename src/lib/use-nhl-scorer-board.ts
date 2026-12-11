"use client";
/**
 * Members' NHL goal scorer board for Home's rail: one read, refreshed every minute and when the
 * tab returns, with the board's own failure rule (a failed refresh hides every price). Signed-out
 * and non-member viewers get no read at all.
 */
import { useEffect, useState } from "react";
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
  const [member, setMember] = useState(false);
  const [board, setBoard] = useState(EMPTY);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let live = true;
    let version = 0;
    const check = async () => {
      const requested = ++version;
      try {
        const a = await supabase.rpc("membership_status");
        if (!live || requested !== version) return;
        setMember(
          !a.error && (a.data?.allowed === true || a.data?.admin === true),
        );
      } catch {
        if (live && requested === version) setMember(false);
      }
    };
    void check();
    const stop = onUserChange(() => {
      setMember(false);
      setBoard(EMPTY);
      void check();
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
      if (pending) return;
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
      if (!live) return;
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
  }, [member]);
  return { member, ...board, now };
}

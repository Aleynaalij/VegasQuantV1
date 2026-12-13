"use client";
/**
 * Projection inputs for NHL games in the next 36 hours. They change only when a new final is
 * recorded, so one read on mount and one every ten minutes is enough. Members only by RLS: anyone
 * else gets empty inputs and no projection is shown.
 */
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  projectSkaters,
  rosterCounts,
  type ProjectionInputs,
} from "@/lib/nhl-projection";

const REFRESH_MS = 10 * 60_000;

export function useNhlProjection(enabled: boolean) {
  const [inputs, setInputs] = useState<ProjectionInputs | null>(null);
  // True when the latest read failed; a retry (manual or the next poll) clears it on success.
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const read = async () => {
      let ok = false;
      try {
        const r = await supabase.rpc("nhl_projection_inputs", { p_hours: 36 });
        if (live && !r.error && r.data && typeof r.data === "object") {
          setInputs(r.data as ProjectionInputs);
          ok = true;
        }
      } catch {
        // Keep the last inputs; a projection is context, never a price.
      }
      if (live) setFailed(!ok);
    };
    void read();
    const poll = window.setInterval(() => void read(), REFRESH_MS);
    return () => {
      live = false;
      window.clearInterval(poll);
    };
  }, [enabled, attempt]);
  return useMemo(() => {
    const read = enabled ? inputs : null;
    return {
      skaters: read?.skaters ?? [],
      projections: projectSkaters(read),
      roster: rosterCounts(read),
      /** False until the first inputs arrive (or while disabled). */
      ready: read !== null,
      /** The latest read failed (the last good inputs, if any, are kept). */
      failed: enabled && failed,
      /** Read again now. */
      retry: () => setAttempt((n) => n + 1),
    };
  }, [enabled, inputs, failed]);
}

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
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const read = async () => {
      try {
        const r = await supabase.rpc("nhl_projection_inputs", { p_hours: 36 });
        if (live && !r.error && r.data && typeof r.data === "object")
          setInputs(r.data as ProjectionInputs);
      } catch {
        // Keep the last inputs; a projection is context, never a price.
      }
    };
    void read();
    const poll = window.setInterval(() => void read(), REFRESH_MS);
    return () => {
      live = false;
      window.clearInterval(poll);
    };
  }, [enabled]);
  return useMemo(() => {
    const read = enabled ? inputs : null;
    return {
      projections: projectSkaters(read),
      roster: rosterCounts(read),
      /** False until the first inputs arrive (or while disabled). */
      ready: read !== null,
    };
  }, [enabled, inputs]);
}

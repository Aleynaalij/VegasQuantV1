"use client";
import { useEffect, useState } from "react";

/**
 * The ?tab= value for a classic (untabbed) desk. Retired pages redirect to `/<sport>?tab=<tool>`;
 * the tabbed desk opens that tab, and the classic desk uses this to show the same tool inline.
 */
export function useClassicTab(enabled: boolean) {
  const [tab, setTab] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const sync = () => setTab(new URLSearchParams(window.location.search).get("tab"));
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [enabled]);
  return tab;
}

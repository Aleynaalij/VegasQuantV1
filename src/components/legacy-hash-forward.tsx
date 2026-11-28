"use client";
import { useEffect } from "react";

/**
 * Old links pointed at the NFL desk's game list on "/" with only a hash (which never reaches the
 * server), so Home (the classic lobby and the new Home alike) forwards them to /nfl itself: on
 * arrival and on a later hash change while Home is open, keeping every query value (repeated keys
 * included). `replace` swaps the old entry, so Back returns to the page before it rather than
 * looping into Home again.
 */
export default function LegacyHashForward() {
  useEffect(() => {
    const forward = () => {
      if (
        window.location.pathname !== "/" ||
        window.location.hash !== "#home-games"
      )
        return;
      window.location.replace(`/nfl${window.location.search}#home-games`);
    };
    forward();
    window.addEventListener("hashchange", forward);
    return () => window.removeEventListener("hashchange", forward);
  }, []);
  return null;
}

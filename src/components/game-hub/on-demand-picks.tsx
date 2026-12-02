"use client";
import { useEffect, useState } from "react";
import PublishedLegBoard from "../published-leg-board";

/**
 * Every pick published on the game (settled ones too), loaded on request rather than with the page:
 * the board reads the game's whole publication history. A link to #game-picks opens it.
 */
export default function OnDemandPicks({ gameId }: { gameId: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const check = () => window.location.hash === "#game-picks" && setOpen(true);
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, []);
  return open ? (
    <PublishedLegBoard key={gameId} gameId={gameId} />
  ) : (
    <div className="gh-note">
      Every selection published on this game, with its original price, case and risk.{" "}
      <button type="button" className="gh-link" onClick={() => setOpen(true)}>
        Show every pick →
      </button>
    </div>
  );
}

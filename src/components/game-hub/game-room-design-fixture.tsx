"use client";

import Link from "next/link";
import { useState } from "react";
import type { LiveSummary } from "@/lib/live-game";
import { MatchupScoreboard } from "./matchup-scoreboard";
import "@/app/game-hub.css";

const teams = { away: "San Antonio", home: "Memphis" };
const live: LiveSummary = {
  sport: "nba",
  state: "in",
  detail: "Q3 · 8:42",
  period: 3,
  clock: "8:42",
  halftime: false,
  away: { name: teams.away, abbreviation: "SA", score: 62, periods: [] },
  home: { name: teams.home, abbreviation: "MEM", score: 58, periods: [] },
  remaining: null,
  teamStats: [],
  box: [],
  players: [],
  plays: [{ period: 3, clock: "8:42", text: "Memphis makes a corner three.", team: "MEM", scoring: true }],
};
const final: LiveSummary = {
  ...live,
  state: "post",
  detail: "Final",
  period: 4,
  clock: null,
  away: { ...live.away, score: 106 },
  home: { ...live.home, score: 112 },
  plays: [{ period: 4, clock: "0:00", text: "The fourth quarter ends.", team: null, scoring: false }],
};

export default function GameRoomDesignFixture() {
  const [state, setState] = useState<"Pregame" | "Live" | "Delayed" | "Final">("Live");

  return (
    <main className="gh gh-design-fixture">
      <p>Local design fixture · fictional score and play · no data requests</p>
      <h1>San Antonio at Memphis</h1>
      <div className="gh-tabs" role="group" aria-label="Fictional game status">
        {(["Pregame", "Live", "Delayed", "Final"] as const).map((item) => (
          <button key={item} type="button" onClick={() => setState(item)} aria-pressed={state === item}>
            {item}
          </button>
        ))}
      </div>
      {state === "Pregame" ? (
        <section className="gh-matchup-live" aria-label="Game schedule">
          <div className="gh-matchup-status"><span>Pregame</span><span>9:30 p.m. ET</span></div>
          <p>Tipoff has not happened. The scoreboard will appear when play starts.</p>
        </section>
      ) : (
        <MatchupScoreboard
          summary={state === "Final" ? final : live}
          delayed={state === "Delayed"}
          fallbackNames={teams}
        />
      )}
      <p className="gh-note"><Link href="/design-preview/zone">Preview The Zone research layout</Link></p>
    </main>
  );
}

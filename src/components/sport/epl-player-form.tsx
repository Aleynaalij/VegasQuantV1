"use client";
import { createContext, useContext, useState, useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { playerForm, type GameLog, type Market } from "@/lib/epl-player-form";
import type { PropRow } from "@/lib/soccer-desk";
import type { SportGame } from "@/lib/sport-contract";
import { faceKey } from "@/lib/zone-faces";
import { roster } from "@/lib/soccer-player-cards";
import type { Lineups } from "@/lib/soccer-lineups";

export const History = createContext<GameLog[] | null>(null);
export function usePlayerLog(id: string, open: boolean) {
  const [rows, set] = useState<GameLog[] | null>(null);
  useEffect(() => {
    set(null);
    if (!open) return;
    const c = new AbortController();
    const read = async () => {
      const { data, error } = await supabase
        .rpc("epl_player_form", { fixture: id })
        .abortSignal(c.signal);
      if (!c.signal.aborted) set(!error && Array.isArray(data) ? data : []);
    };
    void read().catch(() => {
      if (!c.signal.aborted) set([]);
    });
    return () => c.abort();
  }, [id, open]);
  return rows;
}
const units = {
  goals: "goals",
  combined: "G+A",
  assists: "assists",
  shots: "shots on target",
};
export function PlayerHistory({
  r,
  game,
  market,
  lineups,
}: {
  r: PropRow;
  game: SportGame;
  market: Market;
  lineups: Lineups | null;
}) {
  const log = useContext(History);
  const [expanded, toggle] = useState(false);
  if (!log) return null;
  const matches = roster()
    .get(faceKey(r.player))
    ?.filter((e) =>
      [game.home.provider_id, game.away.provider_id].includes(e.club),
    );
  if (matches?.length !== 1) return null;
  const { id, club } = matches[0];
  const side = game.home.provider_id === club ? "home" : "away";
  const xi =
    lineups?.state === "confirmed"
      ? lineups.teams.find((t) => t.side === side)
      : null;
  const starting = xi?.starters.some((p) => p.id === id) === true;
  const f = playerForm(
    log,
    club,
    id,
    market,
    r.line,
    Date.parse(game.start_time),
    starting,
  );
  if (!f?.games.length) return null;
  const five = f.windows[0];
  return (
    <div className="epl-player-form">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => toggle((v) => !v)}
      >
        {five
          ? `L5 · ${five.hits}/5 hit (${five.percent}%)`
          : `${f.games.length} apps · partial data`}{" "}
        {expanded ? "−" : "+"}
      </button>
      {expanded ? (
        <div>
          <strong>
            {f.threshold}+ {units[market]} · EPL
          </strong>
          <p>
            {f.windows
              .map((x) => `L${x.n} · ${x.hits}/${x.n} (${x.percent}%)`)
              .join("   /   ") || "No complete five-game sample"}
          </p>
          {f.projection !== null ? (
            <p>
              VQ projection · experimental · {f.projection.toFixed(1)}{" "}
              {units[market]} per start vs {f.threshold}+ needed. Last 10
              starts, weighted toward recent games.
            </p>
          ) : (
            <p>
              Projection needs a confirmed starting ID and 10 starts with
              recorded stats.
            </p>
          )}
          <small>
            Current club · up to 20 appearances in 30 EPL matches. Hit rates
            describe past results. ~ indicates estimated regulation minutes.
          </small>
          {f.gap ? (
            <small>History stops at a missing match report.</small>
          ) : null}
          <table>
            <thead>
              <tr>
                {["Opponent", "Min", "G", "A", "SOT"].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {f.games.map((g) => (
                <tr key={g.event}>
                  <td>
                    <a
                      href={
                        "https://www.espn.com/soccer/match/_/gameId/" + g.event
                      }
                    >
                      {g.opponent}
                    </a>
                    <small>
                      {g.date.slice(0, 10)} · {g.start ? "Start" : "Sub"}
                    </small>
                  </td>
                  <td>
                    {g.estimated ? "~" : ""}
                    {g.minutes ?? "—"}
                  </td>
                  <td>{g.goals ?? "—"}</td>
                  <td>{g.assists ?? "—"}</td>
                  <td>{g.shots ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

"use client";
import { useState } from "react";
import type { LiveSport } from "@/lib/live-scores";
import type { LiveSummary } from "@/lib/live-game";

const PERIOD: Record<LiveSport, (n: number) => string> = {
  nba: (n) => (n <= 4 ? `Q${n}` : `OT${n - 4 > 1 ? n - 4 : ""}`),
  nfl: (n) => (n <= 4 ? `Q${n}` : "OT"),
  nhl: (n) => (n <= 3 ? `P${n}` : n === 4 ? "OT" : "SO"),
  ncaab: (n) => (n <= 2 ? `H${n}` : `OT${n - 2 > 1 ? n - 2 : ""}`),
};

/** The Live tab: period scores, team stats, the box score by team, and the latest plays. */
export default function LiveBoard({
  sport,
  summary,
  status,
}: {
  sport: LiveSport;
  summary: LiveSummary | null;
  status: "loading" | "ready" | "unavailable";
}) {
  const [side, setSide] = useState<"away" | "home">("away");
  if (!summary)
    return (
      <p className="gh-note" role="status">
        {status === "loading"
          ? "Loading the live box score…"
          : status === "ready"
            ? "No live box score for this game yet. It appears here at the start."
            : "The live feed is unavailable right now. It retries on its own."}
      </p>
    );
  if (summary.state === "pre")
    return (
      <p className="gh-note">
        The box score, team stats and plays appear here at the start.
      </p>
    );
  const periods = Math.max(
    summary.away.periods.length,
    summary.home.periods.length,
  );
  const team = summary.box.find((b) => b.side === side);
  return (
    <div className="gh-live-board">
      {status === "unavailable" && (
        <p className="gh-note" role="status">
          Stats delayed · last available update, not a fresh box score.
        </p>
      )}
      <table className="gh-lines">
        <caption className="sr-only">Score by period</caption>
        <thead>
          <tr>
            <th scope="col">Team</th>
            {Array.from({ length: periods }, (_, i) => (
              <th key={i} scope="col">
                {PERIOD[sport](i + 1)}
              </th>
            ))}
            <th scope="col">T</th>
          </tr>
        </thead>
        <tbody>
          {(["away", "home"] as const).map((s) => (
            <tr key={s}>
              <th scope="row">{summary[s].abbreviation}</th>
              {Array.from({ length: periods }, (_, i) => (
                <td key={i}>{summary[s].periods[i] ?? "–"}</td>
              ))}
              <td>
                <b>{summary[s].score ?? "–"}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {summary.teamStats.length > 0 && (
        <div className="gh-compare">
          <h3>Team stats</h3>
          <div className="gh-compare-head">
            <b>{summary.away.abbreviation}</b>
            <span />
            <b>{summary.home.abbreviation}</b>
          </div>
          {summary.teamStats.map((r) => (
            <div key={r.key} className="gh-compare-row">
              <span>{r.away}</span>
              <em>{r.label}</em>
              <span>{r.home}</span>
            </div>
          ))}
        </div>
      )}

      {summary.box.length > 0 && (
        <div className="gh-box">
          <div className="gh-box-head">
            <h3>Box score</h3>
            <div className="gh-seg" role="group" aria-label="Team">
              {(["away", "home"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={side === s}
                  onClick={() => setSide(s)}
                >
                  {summary[s].abbreviation}
                </button>
              ))}
            </div>
          </div>
          {team?.groups.map((g) => (
            <div key={g.name} className="gh-table-wrap">
              <table className="gh-table">
                <caption>{g.title}</caption>
                <thead>
                  <tr>
                    <th scope="col">Player</th>
                    {g.columns.map((c, i) => (
                      <th key={`${c}-${i}`} scope="col">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((r) => (
                    <tr key={r.player}>
                      <th scope="row">{r.player}</th>
                      {r.values.map((v, i) => (
                        <td key={i}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      {summary.plays.length > 0 && (
        <div className="gh-plays">
          <h3>Latest plays</h3>
          <ol>
            {summary.plays.map((p, i) => (
              <li
                key={p.id ? "play-" + p.id : "row-" + i}
                className={p.scoring ? "gh-scoring" : undefined}
              >
                <small>
                  {p.period ? PERIOD[sport](p.period) : ""} {p.clock || ""}
                  {p.team ? ` · ${p.team}` : ""}
                </small>
                <span>{p.text}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <p className="gh-source">
        Live box score: ESPN. Refreshes every 20 seconds while the game is on.
      </p>
    </div>
  );
}

"use client";
// The NHL desk's Shots on goal tab, members only: every skater with a current FanDuel shots line,
// grouped by game, with VQ's projected shots beside the line. Same rules as the player cards.
import Link from "next/link";
import MembersOnly from "../members-only";
import { useEffect, useState } from "react";
import {
  nhlShotsBoard,
  nhlShotsCoverage,
  nhlShotsCoverageText,
} from "@/lib/nhl-shots-board";
import { gameHubPath } from "@/lib/game-hub-path";
import { useNhlProjection } from "@/lib/use-nhl-projection";
import { useNhlSogPage } from "@/lib/use-nhl-sog-lines";
import "@/app/nba-player-prop.css";
import "./nhl-shots.css";

const odds = (p: number) => (p > 0 ? `+${p}` : `${p}`);
const clock = (t: number | string, weekday = false) =>
  new Date(t).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: weekday ? "short" : undefined,
    hour: "numeric",
    minute: "2-digit",
  });

export default function NhlShots() {
  const read = useNhlSogPage(true);
  const page = read?.page ?? null;
  const member = page?.access === true;
  const { projections, roster, ready, failed, retry } =
    useNhlProjection(member);
  const [now, setNow] = useState(Date.now);
  // Lines expire between reads: re-check every 30 seconds so a stale line leaves on time.
  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(tick);
  }, []);

  if (read === null) return <p role="status">Loading shots lines…</p>;
  if (!page)
    return (
      <p role="status" className="notice">
        Shots lines could not load. Retrying automatically.
      </p>
    );
  if (!member)
    return (
      <div className="pp">
        <MembersOnly
          title="Shots on goal"
          columns={["Skater", "FanDuel line", "VQ projected", "Last 10"]}
        >
          Every skater with a FanDuel shots line tonight, beside Vegas
          Quant&rsquo;s projected shots.
        </MembersOnly>
      </div>
    );
  // Rows wait for the roster check: without it a line can't be tied to one skater.
  if (!ready)
    return failed ? (
      <p role="status" className="notice">
        The roster check for tonight&rsquo;s lines could not load, so no lines
        are shown yet.{" "}
        <button type="button" className="text-link" onClick={retry}>
          Retry
        </button>
      </p>
    ) : (
      <p role="status">Loading shots lines…</p>
    );
  const games = nhlShotsBoard(page, roster, projections, now);
  const count = games.reduce((n, g) => n + g.rows.length, 0);
  return (
    <div className="pp nhl-shots" data-shots-rows={count}>
      <p className="ns-note" role="status">
        <strong>
          {nhlShotsCoverageText(nhlShotsCoverage(page, games, now))}
        </strong>
        {count ? ` ${count} skater lines, earliest game first.` : null}
      </p>
      <p className="ns-note">
        <Link href="/nhl?tab=cheat-sheet">
          Build My NHL Cheat Sheet: shots and goals with recent hit rates →
        </Link>
      </p>
      {games.map((g) => (
        <section
          key={g.gameId}
          className="pp-card"
          aria-label={`${g.game} shots on goal`}
        >
          <h2>
            {g.game} · {clock(g.tipoff, true)} ET
          </h2>
          {g.slug && (
            <Link className="ns-room" href={gameHubPath("nhl", g.slug)}>
              Game Room →
            </Link>
          )}
          <div
            className="ns-scroll"
            tabIndex={0}
            role="region"
            aria-label={`${g.game} lines table`}
          >
            <table className="ns-table">
              <thead>
                <tr>
                  <th scope="col">Skater</th>
                  <th scope="col">Line</th>
                  <th scope="col">Over</th>
                  <th scope="col">Under</th>
                  <th scope="col">
                    <abbr title="Vegas Quant projected shots">VQ</abbr>
                  </th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r.player}>
                    <th scope="row">
                      {r.player}
                      <small>
                        {r.projected
                          ? `${Math.round(r.projected.toi)} min ice time · `
                          : ""}
                        line until {clock(r.until)} ET
                      </small>
                    </th>
                    <td>{r.line}</td>
                    <td>{odds(r.over)}</td>
                    <td>{odds(r.under)}</td>
                    <td>{r.projected ? r.projected.shots.toFixed(1) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      {count ? (
        <Link className="pp-back" href="/parlays?sport=nhl">
          Add shots lines to a lay →
        </Link>
      ) : null}
      <p className="pf-note">
        FanDuel&rsquo;s current line, priced on both sides, from its newest
        pull. A line shows only when one skater on the roster has that name. VQ:
        his shots per 60 × expected ice time, adjusted for the opponent; a dash
        means too few games to project. The shots projection has not been tested
        against these lines yet, so a gap between them is not a signal to bet
        either side.
      </p>
    </div>
  );
}

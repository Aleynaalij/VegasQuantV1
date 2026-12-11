"use client";
// NHL goal scorer cards with player headshots, shortest FanDuel price first. Presentational: the
// caller owns the board read, member check and refresh, so the desk and Home share one rule set.
import { useState } from "react";
import { faceFor, faceInitials } from "@/lib/zone-faces";
import { scorerCards, scoredLine } from "@/lib/nhl-scorer-cards";
import type { ScorerRead } from "@/lib/nhl-scorers";
import { projectionFor } from "@/lib/nhl-projection";
import { useNhlProjection } from "@/lib/use-nhl-projection";
import "./nhl-player-rail.css";

const odds = (p: number) => (p > 0 ? `+${p}` : `${p}`);
const clock = (t: number | string) =>
  new Date(t).toLocaleString("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  });
const day = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });

export default function NhlPlayerRail({
  rows,
  now,
  failed,
  limit = 12,
}: {
  rows: ScorerRead[] | null;
  now: number;
  failed: boolean;
  limit?: number;
}) {
  const cards = scorerCards(rows, now, failed, limit);
  const projections = useNhlProjection(cards.length > 0);
  if (!cards.length) return null;
  const anyProjection = cards.some(
    (c) => projectionFor(projections, c.read.game_id, c.read.player) !== null,
  );
  const anyCurrent = cards.some((c) => c.currentUntil !== null);
  return (
    <section className="nr" aria-label="NHL anytime goal scorer prices">
      <p className="nr-note">
        {anyCurrent
          ? "FanDuel anytime goal prices, shortest first."
          : "No current prices right now. These are FanDuel's last recorded prices from its latest pull."}
      </p>
      <div className="nr-rail g-rail">
        {cards.map(({ read: r, currentUntil }) => {
          const opponent =
            r.team_abbr === r.home
              ? `vs ${r.away}`
              : r.team_abbr === r.away
                ? `@ ${r.home}`
                : `${r.away} @ ${r.home}`;
          const scored = scoredLine(r);
          const proj = projectionFor(projections, r.game_id, r.player);
          return (
            <article
              key={`${r.game_id}:${r.player}`}
              className={`nr-card${currentUntil === null ? " nr-recorded" : ""}`}
            >
              <div className="nr-top">
                <Face name={r.player} team={r.team_abbr} />
              </div>
              <div className="nr-head">
                <b>{r.player}</b>
                <small>
                  {r.team_abbr ? `${r.team_abbr} ${opponent}` : opponent} ·{" "}
                  {day(r.start_time)}
                </small>
              </div>
              <div className="nr-pick">
                <b>{odds(r.odds)}</b>
                <span>Anytime goal</span>
              </div>
              {proj ? (
                <div className="nr-proj">
                  <span>
                    VQ projection <b>{Math.round(proj.goal * 100)}%</b>
                  </span>
                  <small>
                    {proj.shots.toFixed(1)} shots on goal ·{" "}
                    {Math.round(proj.toi)} min
                  </small>
                </div>
              ) : null}
              <div className="nr-facts">
                <span>{r.implied}% implied</span>
                {scored ? (
                  <span>
                    {scored}
                    {r.small ? "*" : ""}
                  </span>
                ) : null}
              </div>
              <small className="nr-source">
                {currentUntil !== null
                  ? `FanDuel · current until ${clock(currentUntil)} ET`
                  : `FanDuel · recorded ${clock(r.observed_at)} ET, not current`}
              </small>
            </article>
          );
        })}
      </div>
      {anyProjection ? (
        <p className="nr-foot">
          VQ projection: his shots per 60 × expected ice time × shooting %,
          adjusted for the opponent. In testing it lands close to
          FanDuel&rsquo;s prices, not ahead of them: read it as context, not an
          edge.
        </p>
      ) : null}
    </section>
  );
}

function Face({ name, team }: { name: string; team: string | null }) {
  const src = faceFor("nhl", name, team);
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span className="nr-face" aria-hidden="true">
      {src && failed !== src ? (
        <img
          src={src}
          alt=""
          width={120}
          height={120}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(src)}
        />
      ) : (
        <span>{faceInitials(name)}</span>
      )}
    </span>
  );
}

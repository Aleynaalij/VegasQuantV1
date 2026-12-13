"use client";
// NHL goal scorer cards with player headshots, shortest FanDuel price first. Presentational: the
// caller owns the board read, member check and refresh, so the desk and Home share one rule set.
import { useState } from "react";
import { faceFor, faceInitials } from "@/lib/zone-faces";
import { scorerCards, scoredLine } from "@/lib/nhl-scorer-cards";
import type { ScorerRead } from "@/lib/nhl-scorers";
import { projectionFor } from "@/lib/nhl-projection";
import { useNhlProjection } from "@/lib/use-nhl-projection";
import { sogLineFor } from "@/lib/nhl-sog-lines";
import { useNhlSogLines } from "@/lib/use-nhl-sog-lines";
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
  const { projections, roster } = useNhlProjection(cards.length > 0);
  const sogLines = useNhlSogLines(cards.length > 0, now);
  if (!cards.length) return null;
  const anyProjection = cards.some(
    (c) => projectionFor(projections, c.read.game_id, c.read.player) !== null,
  );
  const anyCurrent = cards.some((c) => c.currentUntil !== null);
  const anyShots = cards.some(
    (c) =>
      sogLineFor(sogLines, roster, c.read.game_id, c.read.player, now) !== null,
  );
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
          const sog = sogLineFor(sogLines, roster, r.game_id, r.player, now);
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
                    {sog
                      ? `${Math.round(proj.toi)} min expected ice time`
                      : `${proj.shots.toFixed(1)} shots on goal · ${Math.round(proj.toi)} min`}
                  </small>
                </div>
              ) : null}
              {sog ? (
                <div
                  className="nr-sog"
                  aria-label={`Shots on goal: ${
                    proj ? `VQ projects ${proj.shots.toFixed(1)}, ` : ""
                  }FanDuel line ${sog.line}`}
                >
                  <span className="nr-sog-title">Shots on goal</span>
                  <div className="nr-sog-row">
                    {proj ? (
                      <span>
                        <small>VQ projects</small>
                        <b className="nr-sog-vq">{proj.shots.toFixed(1)}</b>
                      </span>
                    ) : null}
                    <span>
                      <small>FanDuel line</small>
                      <b>{sog.line}</b>
                    </span>
                  </div>
                  <small>
                    O {odds(sog.over)} · U {odds(sog.under)} · until{" "}
                    {clock(sog.until)} ET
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
      {anyShots ? (
        <p className="nr-foot">
          Shots on goal: FanDuel&rsquo;s current line beside VQ&rsquo;s
          projected shots. The shots projection has not been tested against
          these lines yet, so a gap between them is not a signal to bet either
          side.
        </p>
      ) : null}
    </section>
  );
}

export function Face({ name, team }: { name: string; team: string | null }) {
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

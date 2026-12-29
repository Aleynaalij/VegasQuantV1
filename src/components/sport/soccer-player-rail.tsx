"use client";
// Premier League player cards: best anytime-goalscorer price across books, with the player's
// lowest shots-on-target line. Presentational: the soccer desk owns the read and member check.
import { useState } from "react";
import { faceInitials } from "@/lib/zone-faces";
import { shirtName, type SoccerCard } from "@/lib/soccer-player-cards";
import type { CSSProperties } from "react";
import { LineupTag } from "./soccer-lineups";
import TeamBadge from "../team-badge";
import { useSoccerLineups } from "@/lib/use-soccer-lineups";
import { lineupStatus } from "@/lib/soccer-lineups";
import "./nhl-player-rail.css";
import "./soccer-player-rail.css";

const odds = (p: number) => (p > 0 ? `+${p}` : `${p}`);
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
const books = (n: number) => (n > 1 ? ` · best of ${n} books` : "");

export default function SoccerPlayerRail({ cards }: { cards: SoccerCard[] }) {
  if (!cards.length) return null;
  return (
    <section className="nr sr" aria-label="Premier League player prices">
      <p className="nr-note">
        Player prices across books · Anytime goalscorers first
      </p>
      <div className="nr-rail g-rail">
        {cards.map((c) => {
          const { game } = c;
          const match = c.club
            ? c.club.side === "home"
              ? `${c.club.abbr} v ${game.away.abbreviation}`
              : `${c.club.abbr} @ ${game.home.abbreviation}`
            : `${game.home.abbreviation} v ${game.away.abbreviation}`;
          const main = c.scorer ?? c.shots ?? c.assist!;
          return (
            <article
              key={`${c.gameId}:${c.player}`}
              className="nr-card sr-card"
            >
              <div
                className="nr-top sr-top"
                style={
                  c.club?.color
                    ? ({ "--club": c.club.color } as CSSProperties)
                    : undefined
                }
                data-club={c.club?.color ? "" : undefined}
              >
                <Face card={c} />
              </div>
              <div className="nr-head">
                <b>{c.player}</b>
                <CardTag card={c} />
                <small>
                  {match} · {when(game.start_time)}
                </small>
              </div>
              {c.scorer ? (
                <div className="nr-pick">
                  <b>{odds(c.scorer.best.price)}</b>
                  <span>Anytime goal</span>
                </div>
              ) : null}
              {c.shots && c.shots.line !== null ? (
                <div className="sr-shots">
                  <span>
                    <small>Shots on target</small>
                    <b>{Math.ceil(c.shots.line)}+</b>
                  </span>
                  <span>
                    <small>{c.shots.best.book}</small>
                    <b>{odds(c.shots.best.price)}</b>
                  </span>
                </div>
              ) : null}
              {c.assist && c.assist.line !== null ? (
                <div className="sr-shots sr-assist">
                  <span>
                    <small>Assists</small>
                    <b>{Math.ceil(c.assist.line)}+</b>
                  </span>
                  <span>
                    <small>{c.assist.best.book} · {when(c.assist.best.observedAt)} ET</small>
                    <b>{odds(c.assist.best.price)}</b>
                  </span>
                </div>
              ) : null}
              <div className="nr-facts">
                <span>{Math.round(main.implied * 100)}% implied</span>
              </div>
              <small className="nr-source">
                {main.best.book}
                {books(main.quotes.length)} · quoted{" "}
                {when(main.best.observedAt)} ET
              </small>
            </article>
          );
        })}
      </div>
      <p className="nr-foot">
        Sportsbook prices, not picks. Quotes can be up to a day old; the time
        each was taken is shown. Player photos: ESPN. Club emblems: Vegas Quant.
      </p>
    </section>
  );
}

function Face({ card }: { card: SoccerCard }) {
  const [failed, setFailed] = useState<string[]>([]);
  const ok = (s: string | null) => (s && !failed.includes(s) ? s : null);
  const photo = ok(card.photo);
  const drop = (s: string) => () => setFailed((f) => [...f, s]);
  if (photo)
    return (
      <span className="nr-face" aria-hidden="true">
        <img
          src={photo}
          alt=""
          width={150}
          height={112}
          loading="lazy"
          decoding="async"
          onError={drop(photo)}
        />
      </span>
    );
  // No headshot (ESPN has one for few Premier League players): dress the card like the back of
  // a shirt in club colours, with the original VQ emblem and squad number. Unknown club: initials.
  if (!card.club)
    return (
      <span className="sr-crest" aria-hidden="true">
        <span>{faceInitials(card.player)}</span>
      </span>
    );
  const number = card.club?.number ?? null;
  return (
    <span className="sr-kit" aria-hidden="true">
      {number ? <b className="sr-kit-num">{number}</b> : null}
      <TeamBadge name={card.game[card.club.side].name} abbr={card.club.abbr} sport="soccer" espnId={card.club.id} size={64} />
      <span className="sr-kit-name">
        {shirtName(card.player)}
        {number ? <i>#{number}</i> : null}
      </span>
    </span>
  );
}

/** A small round face for list rows: ESPN headshot, else original VQ emblem, else initials. */
export function PlayerAvatar({
  player,
  photo,
  club,
}: {
  player: string;
  photo: string | null;
  club: SoccerCard["club"];
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const src = photo && !failed.includes(photo) ? photo : null;
  return (
    <span
      className="sr-avatar"
      data-kind={src ? "photo" : club ? "emblem" : "initials"}
      aria-hidden="true"
    >
      {src ? (
        <img
          src={src}
          alt=""
          width={36}
          height={36}
          loading="lazy"
          decoding="async"
          onError={() => setFailed((f) => [...f, src])}
        />
      ) : club ? (
        <TeamBadge name={club.abbr} abbr={club.abbr} sport="soccer" espnId={club.id} size={24} />
      ) : (
        faceInitials(player)
      )}
    </span>
  );
}

/** Starting / Bench / Not in squad once the match's lineups are confirmed. */
function CardTag({ card }: { card: SoccerCard }) {
  const { game } = card;
  const { data } = useSoccerLineups(game.provider_id, game.start_time);
  return (
    <LineupTag
      status={lineupStatus(card.player, data, card.club?.side ?? null)}
    />
  );
}

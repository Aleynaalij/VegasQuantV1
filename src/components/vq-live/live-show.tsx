"use client";
import Link from "next/link";
import { ArrowLeft, ExternalLink, LineChart, MessagesSquare } from "lucide-react";
import LivePlayer from "./live-player";
import { useLiveClock } from "./use-live-clock";
import { DISPLAY_LABEL, channelLink, currentOccurrence, displayState, etWhen, isoUtc, type LiveShow } from "./view-model";
import "./vq-live.css";

const DESKS: Record<string, { href: string; label: string }> = {
  nfl: { href: "/nfl", label: "NFL Desk" },
  nba: { href: "/nba", label: "NBA Desk" },
  nhl: { href: "/nhl", label: "NHL Desk" },
  ncaab: { href: "/ncaab", label: "NCAAB Desk" },
  soccer: { href: "/soccer", label: "Soccer Desk" },
  ufc: { href: "/ufc", label: "UFC Desk" },
  boxing: { href: "/boxing", label: "Boxing Desk" },
};

/** One show: the official player with channel credit, then its schedule and related links. */
export default function LiveShowView({ show, checkedAt, guideHref = "/live" }: { show: LiveShow; checkedAt: number; guideHref?: string }) {
  const now = useLiveClock(checkedAt);
  const current = currentOccurrence(show, now);
  const channel = channelLink(show.creator.channelUrl);
  const desk = show.sport ? DESKS[show.sport] : undefined;
  const upcoming = show.occurrences
    .filter((o) => o.id !== current?.occurrence.id && o.endsAt > now)
    .sort((a, b) => a.startsAt - b.startsAt);
  return (
    <div className="vql">
      <Link className="vql-back" href={guideHref}><ArrowLeft size={16} aria-hidden="true" /> Programming guide</Link>
      <article className="vql-show" aria-labelledby="vql-show-title">
        <div className="vql-card vql-show-main" data-state={current?.display}>
          <div className="vql-card-top">
            <span className="vql-label">Vegas Quant Live</span>
            {current ? <span className="vql-chip" data-state={current.display}>{DISPLAY_LABEL[current.display]}</span> : null}
          </div>
          <div className="vql-show-body">
            <h1 id="vql-show-title">{show.title}</h1>
            <p className="vql-credit">
              with{" "}
              {channel ? (
                <a href={channel} target="_blank" rel="noopener noreferrer">{show.creator.name} <ExternalLink size={12} aria-hidden="true" /></a>
              ) : show.creator.name}
            </p>
            {current ? (
              <LivePlayer show={show} occurrence={current.occurrence} display={current.display} />
            ) : (
              <p className="vql-sub">Nothing is scheduled for this show yet.</p>
            )}
            {show.description ? <p className="vql-desc">{show.description}</p> : null}
          </div>
        </div>

        <aside className="vql-side">
          {upcoming.length ? (
            <section className="vql-card" aria-labelledby="vql-next-title">
              <div className="vql-card-top"><h2 id="vql-next-title" className="vql-label">Coming up</h2></div>
              <ul className="vql-list">
                {upcoming.map((o) => {
                  const d = displayState(o, now);
                  return (
                    <li key={o.id}>
                      <time dateTime={isoUtc(o.startsAt)}>{etWhen(o.startsAt)}</time>
                      <span className="vql-chip" data-state={d}>{DISPLAY_LABEL[d]}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
          <section className="vql-card" aria-labelledby="vql-more-title">
            <div className="vql-card-top"><h2 id="vql-more-title" className="vql-label">Keep going</h2></div>
            <div className="vql-links">
              {desk ? <Link href={desk.href}><LineChart size={16} aria-hidden="true" /> Research on the {desk.label}</Link> : null}
              <Link href="/community"><MessagesSquare size={16} aria-hidden="true" /> Talk about it in The Zone</Link>
            </div>
          </section>
        </aside>
      </article>
    </div>
  );
}

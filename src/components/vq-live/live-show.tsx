"use client";
import Link from "next/link";
import { ArrowLeft, ExternalLink, LineChart, MessagesSquare } from "lucide-react";
import LivePlayer from "./live-player";
import { GuideChecking, GuideUnavailable } from "./live-directory";
import type { DirectoryLoad, LeaseSource } from "./requests";
import { useLiveDirectory, useMonoNow } from "./use-live";
import { DISPLAY_LABEL, displayFor, etWhen, isoUtc, showItems } from "./view-model";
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

/** One show by its stable slug: the official player with channel credit, its schedule and related links. */
export default function LiveShowView({ load, slug, guideHref = "/live", leaseSource, refreshMs }: {
  load: DirectoryLoad; slug: string; guideHref?: string; leaseSource?: LeaseSource; refreshMs?: number;
}) {
  const state = useLiveDirectory(load, refreshMs);
  const now = useMonoNow(1000);
  const back = <Link className="vql-back" href={guideHref}><ArrowLeft size={16} aria-hidden="true" /> Programming guide</Link>;
  if (state.kind !== "ready") {
    return <div className="vql" data-guide={state.kind}>{back}{state.kind === "loading" ? <GuideChecking /> : <GuideUnavailable title="This show can't be loaded right now" />}</div>;
  }
  const s = state.snapshot;
  const { items, current } = showItems(s, slug, now);
  if (!current) {
    return (
      <div className="vql" data-guide="empty">
        {back}
        <section className="vql-card vql-empty" data-kind="not-on-guide" aria-labelledby="vql-gone-title">
          <h2 id="vql-gone-title">This show isn&apos;t on the guide right now</h2>
          <p>It may have finished, or not be scheduled yet. The guide shows every show coming up.</p>
          <Link className="vql-btn" href={guideHref}>See the guide</Link>
        </section>
      </div>
    );
  }
  const display = displayFor(s, current, now);
  const desk = current.sport ? DESKS[current.sport.toLowerCase()] : undefined;
  const upcoming = items.filter((i) => i.occurrenceId !== current.occurrenceId);
  return (
    <div className="vql" data-guide="ready">
      {back}
      <article className="vql-show" aria-labelledby="vql-show-title">
        <div className="vql-card vql-show-main" data-state={display}>
          <div className="vql-card-top">
            <span className="vql-label">Vegas Quant Live</span>
            <span className="vql-chip" data-state={display}>{DISPLAY_LABEL[display]}</span>
          </div>
          <div className="vql-show-body">
            <h1 id="vql-show-title">{current.showTitle}</h1>
            <p className="vql-credit">
              with{" "}
              {current.creatorChannelUrl ? (
                <a href={current.creatorChannelUrl} target="_blank" rel="noopener noreferrer">{current.creatorName} <ExternalLink size={12} aria-hidden="true" /></a>
              ) : current.creatorName}
            </p>
            <LivePlayer item={current} display={display} leaseSource={leaseSource} />
            {current.description ? <p className="vql-desc">{current.description}</p> : null}
          </div>
        </div>

        <aside className="vql-side">
          {upcoming.length ? (
            <section className="vql-card" aria-labelledby="vql-next-title">
              <div className="vql-card-top"><h2 id="vql-next-title" className="vql-label">Coming up</h2></div>
              <ul className="vql-list">
                {upcoming.map((i) => {
                  const d = displayFor(s, i, now);
                  return (
                    <li key={i.occurrenceId}>
                      <time dateTime={isoUtc(i.startsAtMs)}>{etWhen(i.startsAtMs)}</time>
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

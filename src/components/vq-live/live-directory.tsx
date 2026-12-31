"use client";
import Link from "next/link";
import { CalendarClock, CloudOff, MessagesSquare, Radio } from "lucide-react";
import LiveFeaturedCard from "./live-featured-card";
import type { DirectoryLoad } from "./requests";
import { useLiveDirectory, useMonoNow } from "./use-live";
import { DISPLAY_LABEL, displayFor, etTime, featuredItem, guideDays, isoUtc, onGuide } from "./view-model";
import "./vq-live.css";

export function LiveHeader() {
  return (
    <header className="vql-head">
      <p className="vql-eyebrow"><Radio size={14} aria-hidden="true" /> Vegas Quant Live <span>// Programming guide</span></p>
      <h1>Live sports shows from creators we work with</h1>
      <p className="vql-sub">Shows stream on the creator&apos;s own YouTube channel. Times are Eastern.</p>
    </header>
  );
}

export function GuideUnavailable({ title = "The guide can't be loaded right now" }: { title?: string }) {
  return (
    <section className="vql-card vql-empty" data-kind="unavailable" aria-labelledby="vql-unavail-title">
      <CloudOff size={22} aria-hidden="true" />
      <h2 id="vql-unavail-title">{title}</h2>
      <p>We only show what we can confirm. Check back in a moment, or head to The Zone.</p>
      <Link className="vql-btn" href="/community"><MessagesSquare size={16} aria-hidden="true" /> Go to The Zone</Link>
    </section>
  );
}

export function GuideChecking() {
  return <section className="vql-card vql-empty vql-checking" role="status" aria-live="polite"><p>Checking the guide…</p></section>;
}

/**
 * The Vegas Quant Live programming guide: the server's featured show, then every show by Eastern
 * day. `showHref` is a template: `{slug}` is replaced with the show's slug.
 */
export default function LiveDirectoryView({ load, showHref = "/live/{slug}", refreshMs }: { load: DirectoryLoad; showHref?: string; refreshMs?: number }) {
  const href = (slug: string) => showHref.replace("{slug}", encodeURIComponent(slug));
  const state = useLiveDirectory(load, refreshMs);
  const now = useMonoNow(1000);
  if (state.kind !== "ready") {
    return <div className="vql" data-guide={state.kind}><LiveHeader />{state.kind === "loading" ? <GuideChecking /> : <GuideUnavailable />}</div>;
  }
  const s = state.snapshot;
  const items = onGuide(s, now);
  const top = featuredItem(s, now);
  return (
    <div className="vql" data-guide={items.length ? "ready" : "empty"}>
      <LiveHeader />
      {top ? (
        <LiveFeaturedCard item={top} display={displayFor(s, top, now)} href={href(top.showSlug)} />
      ) : !items.length ? (
        <section className="vql-card vql-empty" data-kind="empty" aria-labelledby="vql-empty-title">
          <CalendarClock size={22} aria-hidden="true" />
          <h2 id="vql-empty-title">No shows on the guide right now</h2>
          <p>New shows appear here once they are scheduled. Until then, the conversation is in The Zone.</p>
          <Link className="vql-btn" href="/community"><MessagesSquare size={16} aria-hidden="true" /> Go to The Zone</Link>
        </section>
      ) : null}

      {items.length ? (
        <section className="vql-guide" aria-labelledby="vql-guide-title">
          <h2 id="vql-guide-title" className="vql-label">Schedule</h2>
          {guideDays(items).map((day) => (
            <div key={day.key} className="vql-day">
              <h3>{day.label}</h3>
              <ul>
                {day.items.map((item) => {
                  const display = displayFor(s, item, now);
                  return (
                    <li key={item.occurrenceId}>
                      <Link className="vql-row" href={href(item.showSlug)} data-state={display}>
                        <time dateTime={isoUtc(item.startsAtMs)}>{etTime(item.startsAtMs)}</time>
                        <span className="vql-row-main">
                          <b>{item.showTitle}</b>
                          <small>{item.creatorName}{item.sport ? ` · ${item.sport.toUpperCase()}` : ""}</small>
                        </span>
                        <span className="vql-chip" data-state={display}>{DISPLAY_LABEL[display]}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      ) : null}
      <p className="vql-foot">Vegas Quant doesn&apos;t count viewers or control the streams. Playback, chat and ads are YouTube&apos;s.</p>
    </div>
  );
}

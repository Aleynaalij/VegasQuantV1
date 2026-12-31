"use client";
import Link from "next/link";
import { CalendarClock, MessagesSquare, Radio } from "lucide-react";
import LiveFeaturedCard from "./live-featured-card";
import { DISPLAY_LABEL, etTime, featured, guideDays, guideRows, isoUtc, type LiveDirectory } from "./view-model";
import { useLiveClock } from "./use-live-clock";
import "./vq-live.css";

/**
 * The Vegas Quant Live programming guide: the featured show, then every show by Eastern day.
 * `showHref` is a template: `{slug}` is replaced with the show's slug.
 */
export default function LiveDirectoryView({ directory, showHref = "/live/{slug}" }: { directory: LiveDirectory; showHref?: string }) {
  const href = (slug: string) => showHref.replace("{slug}", encodeURIComponent(slug));
  const now = useLiveClock(directory.checkedAt);
  const rows = guideRows(directory, now);
  const top = featured(rows);
  const days = guideDays(rows);
  return (
    <div className="vql">
      <header className="vql-head">
        <p className="vql-eyebrow"><Radio size={14} aria-hidden="true" /> Vegas Quant Live <span>// Programming guide</span></p>
        <h1>Live sports shows from creators we work with</h1>
        <p className="vql-sub">Shows stream on the creator&apos;s own YouTube channel. Times are Eastern.</p>
      </header>

      {top ? (
        <LiveFeaturedCard row={top} href={href(top.show.slug)} />
      ) : (
        <section className="vql-card vql-empty" aria-labelledby="vql-empty-title">
          <CalendarClock size={22} aria-hidden="true" />
          <h2 id="vql-empty-title">No shows on the guide right now</h2>
          <p>New shows appear here once they are scheduled. Until then, the conversation is in The Zone.</p>
          <Link className="vql-btn" href="/community"><MessagesSquare size={16} aria-hidden="true" /> Go to The Zone</Link>
        </section>
      )}

      {days.length ? (
        <section className="vql-guide" aria-labelledby="vql-guide-title">
          <h2 id="vql-guide-title" className="vql-label">Schedule</h2>
          {days.map((day) => (
            <div key={day.key} className="vql-day">
              <h3>{day.label}</h3>
              <ul>
                {day.rows.map(({ show, occurrence, display }) => (
                  <li key={occurrence.id}>
                    <Link className="vql-row" href={href(show.slug)} data-state={display}>
                      <time dateTime={isoUtc(occurrence.startsAt)}>{etTime(occurrence.startsAt)}</time>
                      <span className="vql-row-main">
                        <b>{show.title}</b>
                        <small>{show.creator.name}{show.sport ? ` · ${show.sport.toUpperCase()}` : ""}</small>
                      </span>
                      <span className="vql-chip" data-state={display}>{DISPLAY_LABEL[display]}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ) : null}
      <p className="vql-foot">Vegas Quant doesn&apos;t count viewers or control the streams. Playback, chat and ads are YouTube&apos;s.</p>
    </div>
  );
}

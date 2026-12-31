import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { DISPLAY_LABEL, etWhen, isoUtc, type GuideRow } from "./view-model";

/**
 * The featured show: live (only with fresh evidence) or up next. Self-contained so The Zone can
 * adopt it later without importing the whole guide.
 */
export default function LiveFeaturedCard({ row, href }: { row: GuideRow; href: string }) {
  const { show, occurrence, display } = row;
  const live = display === "live";
  return (
    <section className="vql-card vql-featured" data-state={display} aria-labelledby={`vql-f-${occurrence.id}`}>
      <div className="vql-card-top">
        <span className="vql-label">{live ? "On now" : "Up next"}</span>
        <span className="vql-chip" data-state={display}>{DISPLAY_LABEL[display]}</span>
      </div>
      <div className="vql-featured-body">
        <h2 id={`vql-f-${occurrence.id}`}>{show.title}</h2>
        <p className="vql-credit">with {show.creator.name}{show.sport ? ` · ${show.sport.toUpperCase()}` : ""}</p>
        {!live ? <p className="vql-when"><time dateTime={isoUtc(occurrence.startsAt)}>{etWhen(occurrence.startsAt)}</time></p> : null}
        <Link className="vql-btn" href={href}>
          {live ? "Watch the show" : "Show details"} <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

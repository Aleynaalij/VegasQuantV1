import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { DISPLAY_LABEL, etWhen, isoUtc, type LiveDisplay, type LiveDirectoryItem } from "./view-model";

/**
 * The featured show the server chose (VQL-001 `featured`): "On now" only while its LIVE receipt
 * holds, otherwise "Up next". Self-contained so The Zone can adopt it without the whole guide.
 */
export default function LiveFeaturedCard({ item, display, href }: { item: LiveDirectoryItem; display: LiveDisplay; href: string }) {
  const live = display === "live";
  const started = display === "unknown";
  return (
    <section className="vql-card vql-featured" data-state={display} aria-labelledby={`vql-f-${item.occurrenceId}`}>
      <div className="vql-card-top">
        <span className="vql-label">{live ? "On now" : started ? "Featured" : "Up next"}</span>
        <span className="vql-chip" data-state={display}>{DISPLAY_LABEL[display]}</span>
      </div>
      <div className="vql-featured-body">
        <h2 id={`vql-f-${item.occurrenceId}`}>{item.showTitle}</h2>
        <p className="vql-credit">with {item.creatorName}{item.sport ? ` · ${item.sport.toUpperCase()}` : ""}</p>
        {!live ? <p className="vql-when"><time dateTime={isoUtc(item.startsAtMs)}>{etWhen(item.startsAtMs)}</time></p> : null}
        <Link className="vql-btn" href={href}>
          {live ? "Watch the show" : "Show details"} <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

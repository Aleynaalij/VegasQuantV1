import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ResearchSpotlight } from "@/lib/zone-research-spotlight";

const published = (iso: string) => new Intl.DateTimeFormat("en-US", {
  month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZone:"America/New_York",
}).format(new Date(iso)) + " ET";

/** Neutral, authorized research navigation. No sportsbook price, selection, Add, copy or wager. */
export default function ResearchSpotlightCard({ spotlight }: { spotlight: ResearchSpotlight | null }) {
  const entry = spotlight?.publication;
  const ready = spotlight?.status === "ready";
  return (
    <section className="zd-card zd-bet zd-research-spotlight" aria-labelledby="zd-bet-title">
      <div className="zd-card-top">
        <h2 id="zd-bet-title">Research Spotlight</h2>
        <span className="zd-chip">Research only</span>
      </div>
      {entry ? (
        <>
          <p className="zd-bet-matchup">{entry.today ? "Today’s publication" : "Recent publication · archive"}</p>
          <p className="zd-bet-why"><b>{entry.label}</b></p>
          <p className="zd-meta">Published {published(entry.publishedAt)}</p>
          <Link className="zd-gold-link" href={entry.href} prefetch={false}>
            Open original research <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </>
      ) : (
        <p className="zd-bet-why" role="status">
          {spotlight?.status === "loading" ? "Checking published Dealer research…"
            : ready ? "No recent verified Dealer publication was found in this review."
            : "Published research could not be verified. Browse the sports desks."}
        </p>
      )}
      <p className="zd-caveat">No current favorite is certified by the available data. Exact live price and positive player availability must both be verified before a line is recommended.</p>
      {ready && spotlight && (
        <p className="zd-meta" data-spotlight-counts>
          Reviewed {spotlight.observed} published {spotlight.observed === 1 ? "card" : "cards"} today{spotlight.bounded ? " (latest 100 publications checked)" : ""} · {spotlight.eligible} certified · {spotlight.ranked} ranked. Current quotes not independently certified.
        </p>
      )}
      {!entry && (
        <div className="zd-bet-foot" aria-label="Explore sports desks">
          <Link className="zd-gold-link" href="/nba">NBA</Link>
          <Link className="zd-gold-link" href="/nfl">NFL</Link>
          <Link className="zd-gold-link" href="/nhl">NHL</Link>
        </div>
      )}
    </section>
  );
}

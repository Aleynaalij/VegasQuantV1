import Link from "next/link";
import { Lock } from "lucide-react";
import "./members-only.css";

/**
 * The one "members only" card (Mike, Dec 25: the app showed it three different ways). It says
 * what the locked section holds and offers one way in. Every locked desk section uses this, so a
 * guest sees the same thing everywhere and always learns what they are missing.
 */
export default function MembersOnly({
  title,
  children,
  action = "Sign in or join",
  href = "/membership",
  compact = false,
  columns,
}: {
  /** What is locked, e.g. "Goal scorer research". */
  title: string;
  /** One or two sentences on what members see here. */
  children?: React.ReactNode;
  action?: string;
  href?: string;
  /** A single line inside a card or row, instead of a full panel. */
  compact?: boolean;
  /**
   * A whole tab that is members-only: its column headings over blurred placeholder rows, so a
   * guest sees the shape of what's inside instead of a bare lock (audit, Dec 25). No real data.
   */
  columns?: string[];
}) {
  const card = (
    <div className="members-only" data-compact={compact ? "true" : undefined}>
      <span className="members-only-icon" aria-hidden="true">
        <Lock size={compact ? 14 : 16} />
      </span>
      <div className="members-only-copy">
        <b>{title}</b>
        {children ? <p>{children}</p> : null}
      </div>
      <Link className="members-only-action" href={href} prefetch={false}>
        {action}
        <span aria-hidden="true"> →</span>
      </Link>
    </div>
  );
  if (!columns?.length) return card;
  return (
    <div className="members-only-preview">
      <div className="members-only-table" aria-hidden="true">
        <div className="members-only-row members-only-head">
          {columns.map((c) => (
            <span key={c}>{c}</span>
          ))}
        </div>
        {[0, 1, 2, 3].map((r) => (
          <div className="members-only-row" key={r}>
            {columns.map((c, i) => (
              <i key={c} style={{ width: `${i ? 46 + ((r * 13 + i * 7) % 30) : 70 + ((r * 11) % 22)}%` }} />
            ))}
          </div>
        ))}
      </div>
      {card}
    </div>
  );
}

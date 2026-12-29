"use client";
import { deskTabOrder, sameQueryBesidesTab } from "@/lib/desk-tabs";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { LucideIcon } from "lucide-react";
import SportIcon from "../sport-icon";
import "./desk-frame.css";

export type DeskSport =
  | "nfl"
  | "nba"
  | "nhl"
  | "ncaab"
  | "soccer"
  | "ufc"
  | "boxing";

export type DeskStat = {
  label: string;
  /** null while loading: the tile shows a placeholder, never a guessed number. */
  value: number | string | null;
  live?: boolean;
};

export type DeskTab = {
  buttonRef?: React.Ref<HTMLButtonElement>;
  id: string;
  /** Make an existing tab the desk overview without changing its shared URL. */
  overview?: boolean;
  label: string;
  icon: LucideIcon;
  /** A small badge on the tab (games today, priced props). Omitted when unknown. */
  count?: number | null;
  panel: ReactNode;
};

/** Per-sport identity: the name on the hero and a short cue, three words or fewer. */
const IDENTITY: Record<DeskSport, { name: string; cue: string }> = {
  nfl: { name: "NFL", cue: "Sundays, decoded" },
  nba: { name: "NBA", cue: "Player and matchup research" },
  nhl: { name: "NHL", cue: "Ice-cold reads" },
  ncaab: { name: "College hoops", cue: "College matchup research" },
  soccer: { name: "Premier League", cue: "Ninety minutes, priced" },
  ufc: { name: "UFC", cue: "Fight cards and markets" },
  boxing: { name: "Boxing", cue: "Twelve rounds, priced" },
};

/** Line art of each sport's playing surface, drawn behind the hero. Decorative only. */
function SurfaceArt({ sport }: { sport: DeskSport }) {
  return (
    <svg
      className="desk-hero-art"
      viewBox="0 0 320 180"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
      preserveAspectRatio="xMaxYMid slice"
    >
      {sport === "nfl" ? (
        <>
          <rect x="10" y="20" width="300" height="140" rx="6" />
          {Array.from({ length: 9 }, (_, i) => (
            <path key={i} d={`M${40 + i * 30} 20v140`} />
          ))}
          <path d="M10 20h30v140H10M280 20h30v140h-30" />
          <path d="M150 60l10-8 10 8M150 120l10 8 10-8" />
        </>
      ) : sport === "nhl" ? (
        <>
          <rect x="10" y="20" width="300" height="140" rx="60" />
          <path d="M160 20v140M110 20v140M210 20v140" />
          <circle cx="160" cy="90" r="22" />
          <circle cx="70" cy="60" r="16" />
          <circle cx="70" cy="120" r="16" />
          <circle cx="250" cy="60" r="16" />
          <circle cx="250" cy="120" r="16" />
        </>
      ) : sport === "ufc" ? (
        <>
          <path d="M118 22h84l60 40v56l-60 40h-84l-60-40V62z" />
          <path d="M126 46h68l42 28v32l-42 28h-68l-42-28V74z" />
          <circle cx="160" cy="90" r="18" />
        </>
      ) : sport === "boxing" ? (
        <>
          <rect x="70" y="20" width="180" height="140" />
          <path d="M70 48h180M70 76h180M70 104h180M70 132h180" />
          <circle cx="70" cy="20" r="6" />
          <circle cx="250" cy="20" r="6" />
          <circle cx="70" cy="160" r="6" />
          <circle cx="250" cy="160" r="6" />
        </>
      ) : sport === "soccer" ? (
        <>
          <rect x="10" y="20" width="300" height="140" />
          <path d="M160 20v140" />
          <circle cx="160" cy="90" r="26" />
          <path d="M10 55h44v70H10M310 55h-44v70h44M10 72h16v36H10M310 72h-16v36h16" />
        </>
      ) : (
        <>
          <rect x="10" y="20" width="300" height="140" rx="4" />
          <path d="M160 20v140" />
          <circle cx="160" cy="90" r="24" />
          <path d="M10 62h60v56H10M310 62h-60v56h60" />
          <path d="M10 34c90 0 90 112 0 112M310 34c-90 0-90 112 0 112" />
        </>
      )}
    </svg>
  );
}

/** The top of every desk: who this is (art, name, cue) and the day in three numbers. */
export function DeskHero({
  children,
  cue,
  sport,
  stats,
  title,
  deskName,
  competitionHeading = false,
  headingId,
}: {
  children?: ReactNode;
  cue?: string;
  sport: DeskSport;
  stats: DeskStat[];
  /** Overrides the sport name, e.g. a season label. */
  title?: string;
  /** Stable desk identity; event or competition stays in secondary context. */
  deskName?: string;
  competitionHeading?: boolean;
  /** id for the h1, when a surrounding section is labelled by it. */
  headingId?: string;
}) {
  const id = IDENTITY[sport];
  const heading=deskName??title??id.name;
  const context=deskName&&title&&title!==deskName&&!competitionHeading?[title,cue??id.cue].filter(Boolean).join(" · "):cue??id.cue;
  return (
    <section
      className="desk-hero"
      data-sport={sport}
      aria-label={deskName??`${title ?? id.name} desk`}
    >
      <SurfaceArt sport={sport} />
      <div className={`desk-hero-id${deskName?" vq-desk-title-row":""}`} data-vq-desk-title={deskName?sport:undefined}>
        <span className="desk-hero-mark" aria-hidden="true">
          <SportIcon sport={sport} />
        </span>
        <div>
          <h1 id={headingId}>{heading}</h1>
          {competitionHeading&&title&&<h2 className="vq-desk-competition">{title}</h2>}
          <p>{context}</p>
        </div>
      </div>
      {children}
      {stats.length ? (
        <dl className="desk-hero-stats">
          {stats.map((s) => (
            <div key={s.label} className={s.live ? "is-live" : undefined}>
              <dt>{s.label}</dt>
              <dd>
                {s.value === null ? (
                  <span className="desk-hero-wait">
                    <span className="sr-only">Loading</span>
                  </span>
                ) : (
                  s.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}

const readTab = (ids: string[]) => {
  if (typeof window === "undefined") return null;
  const t = new URLSearchParams(window.location.search).get("tab");
  return t && ids.includes(t) ? t : null;
};

/**
 * The desk's sections as tabs. The choice lives in ?tab= so a shared link or Back lands on the
 * same tab. A tab mounts the first time it opens and then stays mounted, so returning is instant
 * and no section re-fetches just because it was hidden.
 */
export function DeskTabs({
  sport,
  tabs: given,
  label,
}: {
  sport: DeskSport;
  tabs: DeskTab[];
  label: string;
}) {
  const tabs = deskTabOrder(given);
  const ids = tabs.map((t) => t.id);
  const first = ids[0];
  const [active, setActive] = useState(first);
  const [seen, setSeen] = useState<Set<string>>(() => new Set([first]));
  const bar = useRef<HTMLDivElement>(null);
  const idKey = ids.join("|");
  useEffect(() => {
    const sync = () => {
      const t = readTab(idKey.split("|")) ?? first;
      setActive(t);
      setSeen((s) => (s.has(t) ? s : new Set(s).add(t)));
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [idKey, first]);
  const choose = useCallback(
    (t: string) => {
      setActive(t);
      setSeen((s) => (s.has(t) ? s : new Set(s).add(t)));
      const url = new URL(window.location.href);
      if (t === first) url.searchParams.delete("tab");
      else url.searchParams.set("tab", t);
      url.hash = "";
      window.history.pushState(null, "", url);
      // Keep the bar in view so the new tab's content starts right under it.
      const top = bar.current?.getBoundingClientRect().top ?? 0;
      if (top < 0 || top > window.innerHeight * 0.6)
        bar.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    },
    [first],
  );
  // A link inside the desk to one of its own tabs (Research → "Goal scorers" is /nhl?tab=scorers)
  // is a soft navigation that fires no popstate, so it changed the URL but not the tab. Catch it
  // before Next's Link does and switch the tab here; an anchor in the link (?tab=x#id) scrolls once
  // that tab has mounted.
  useEffect(() => {
    const ids = idKey.split("|");
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (
        !(a instanceof HTMLAnchorElement) ||
        (a.target && a.target !== "_self")
      )
        return;
      // Bare #anchor links keep the browser's own in-page jump.
      if (a.getAttribute("href")?.startsWith("#")) return;
      const url = new URL(a.href, window.location.href);
      if (
        url.origin !== window.location.origin ||
        url.pathname !== window.location.pathname
      )
        return;
      // Only a link that names one of this desk's tabs and changes nothing else in the query
      // (?league= and the like): any other same-page link navigates normally.
      const t = url.searchParams.get("tab");
      if (!t || !ids.includes(t) || !sameQueryBesidesTab(url.search)) return;
      e.preventDefault();
      choose(t);
      const id = url.hash.slice(1);
      // Keep the anchor (a rule chip's ?tab=trends#VQ-NBA-04) and announce it, so a section that
      // opens on its hash (the NBA rulebook) reveals it whether the tab just mounted or was open.
      if (id) {
        const at = new URL(window.location.href);
        at.hash = url.hash;
        window.history.replaceState(window.history.state, "", at);
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      }
      if (id)
        window.setTimeout(
          () =>
            document
              .getElementById(decodeURIComponent(id))
              ?.scrollIntoView({ block: "start", behavior: "smooth" }),
          60,
        );
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [idKey, first, choose]);
  const onKey = (e: React.KeyboardEvent, i: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next =
      tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    choose(next.id);
    document.getElementById(`desk-tab-${sport}-${next.id}`)?.focus();
  };
  // A lone tab is not a choice (audit, Dec 25: soccer showed one "Fixtures" tab): show its
  // panel with no bar.
  if (tabs.length === 1)
    return (
      <div className="desk-tabs" data-sport={sport} data-single="true">
        <section
          id={`desk-panel-${sport}-${tabs[0].id}`}
          aria-label={label}
          className="desk-panel"
        >
          {tabs[0].panel}
        </section>
      </div>
    );
  return (
    <div className="desk-tabs" data-sport={sport}>
      <div className="desk-tabs-bar" ref={bar}>
        <div role="tablist" aria-label={label} className="desk-tabs-list">
          {tabs.map((t, i) => {
            const on = t.id === active;
            const Icon = t.icon;
            return (
              <button
                ref={t.buttonRef}
                key={t.id}
                id={`desk-tab-${sport}-${t.id}`}
                type="button"
                role="tab"
                aria-selected={on}
                aria-controls={`desk-panel-${sport}-${t.id}`}
                tabIndex={on ? 0 : -1}
                className={on ? "is-active" : undefined}
                onClick={() => choose(t.id)}
                onKeyDown={(e) => onKey(e, i)}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{t.label}</span>
                {typeof t.count === "number" && t.count > 0 ? (
                  <small>{t.count}</small>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
      {tabs.map((t) =>
        seen.has(t.id) ? (
          <section
            key={t.id}
            id={`desk-panel-${sport}-${t.id}`}
            role="tabpanel"
            aria-labelledby={`desk-tab-${sport}-${t.id}`}
            className="desk-panel"
            hidden={t.id !== active}
          >
            {t.panel}
          </section>
        ) : null,
      )}
    </div>
  );
}

/** A big tappable tile into a deeper page: an icon, two words and an arrow. */
export function DeskLink({
  href,
  icon: Icon,
  title,
  note,
}: {
  href: string;
  icon: LucideIcon;
  title: string;
  note?: string;
}) {
  return (
    <Link prefetch={false} href={href} className="desk-link">
      <span className="desk-link-icon" aria-hidden="true">
        <Icon size={20} />
      </span>
      <span className="desk-link-text">
        <b>{title}</b>
        {note ? <small>{note}</small> : null}
      </span>
      <span className="desk-link-go" aria-hidden="true">
        →
      </span>
    </Link>
  );
}

export function DeskLinks({ children }: { children: ReactNode }) {
  return <div className="desk-links">{children}</div>;
}

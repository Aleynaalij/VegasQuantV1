import Link from "next/link";
import "@/app/sports-switcher.css";
import "@/app/zone-focus.css";
import BrandMark from "./brand-mark";
import InstallApp from "./install-app";
import { NotificationBell as UpdateInbox } from "./notification-provider";
import AccountLink from "./account-link";
import SwipeTabs from "./swipe-tabs";
import TabScrub from "./tab-scrub";
import AdminOnly from "./admin-only";
import FrankAnniversaryGate, { NhlChipHold } from "./frank-anniversary-gate";
import OutlineSportIcon from "./sport-icon";
import ColorSportIcon from "./home3/home-sport-mark";
import SportsDeskMenu from "./sports-desk-menu";
import { ChevronRight } from "lucide-react";
import { liveSports, SPORTS, type Sport } from "@/lib/sports";
import {
  ArrowUpRight,
  BookOpen,
  Users,
  History,
  LayoutDashboard,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import type { ReactNode } from "react";
export function Badge({
  children,
  tone = "muted",
}: {
  children: ReactNode;
  tone?: string;
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
export function Panel({
  id,
  title,
  aside,
  children,
  className = "",
}: {
  id?: string;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={`panel ${className}`}>
      <div className="panel-head">
        <h2>{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
export function Empty({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-symbol">
        <BookOpen size={24} />
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
export function Stat({
  label,
  value,
  note,
  tone = "",
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  tone?: string;
}) {
  return (
    <div className="stat">
      <span>{label}</span>
      <strong className={tone}>{value}</strong>
      {note && <small>{note}</small>}
    </div>
  );
}
export function Shell({
  deskSearch,
  deskContext,
  children,
  active = "home",
  sport: requested,
  soccer = false,
  ufc = false,
  boxing = false,
}: {
  deskSearch?: ReactNode;
  deskContext?: ReactNode;
  children: ReactNode;
  active?: string;
  sport?: Sport;
  /** The Premier League desk: not a Sport key yet, but it selects its own chip in the rail. */
  soccer?: boolean;
  /** The UFC desk, beside soccer in the rail. */
  ufc?: boolean;
  /** The boxing desk, beside UFC in the rail. */
  boxing?: boolean;
}) {
  // Only a page that names its (live) sport selects that chip and shows its sport-only card;
  // pages without one (the lobby, The Zone across sports, lays, profiles) select no sport.
  // Their links still default to the NFL chrome.
  const pageSport =
    requested && SPORTS[requested]?.live ? requested : undefined;
  const sport = pageSport ?? "nfl";
  const deskKey=active==="home"?(pageSport??(soccer?"soccer":ufc?"ufc":boxing?"boxing":undefined)):undefined;
  const deskName=deskKey?(deskKey==="soccer"?"Soccer Desk":deskKey==="boxing"?"Boxing Desk":deskKey==="ufc"?"UFC Desk":`${SPORTS[deskKey].label} Desk`):null;
  const SportIcon =
    boxing || ufc || (active === "home" && sport === "ncaab")
      ? ColorSportIcon
      : OutlineSportIcon;
  // The neutral lobby (/) belongs to no sport: no chip is selected and no sport-only claims show.
  const lobby = active === "lobby";
  const community =
    sport === "nfl" ? "/community" : `/community?sport=${sport}`;
  const records =
    sport === "nfl" ? "/history" : `${SPORTS[sport].home}/records`;
  const sportSection = [
    "game",
    "feed",
    "history",
    "performance",
    "community",
  ].includes(active)
    ? active
    : "home";
  const nflHref = (
    {
      // The Zone's default view is every sport, so the NFL chip has to name its sport: a bare
      // /community link from the Zone points at the page you are already on and does nothing.
      community: "/community?sport=nfl",
      home: SPORTS.nfl.home,
      game: "/nfl",
      feed: "/feed",
      history: "/history",
      performance: "/history",
    } as Record<string, string>
  )[sportSection];
  const nbaHref = (
    {
      community: "/community?sport=nba",
      home: "/nba",
      game: "/nba?tab=trends",
      feed: "/community?sport=nba",
      history: "/nba?tab=record",
      performance: "/nba?tab=record",
    } as Record<string, string>
  )[sportSection];
  // Each sport's chip keeps you in the same section where that sport has one.
  const chipHref = (key: Sport) =>
    key === "nfl"
      ? nflHref
      : key === "nba"
        ? nbaHref
        : sportSection === "community"
          ? `/community?sport=${key}`
          : ["history", "performance"].includes(sportSection)
            ? `${SPORTS[key].home}/records`
            : SPORTS[key].home;
  return (
    <div className={`shell screen-${active}`} data-vq-sport-desk={deskKey}>
      <SwipeTabs />
      <FrankAnniversaryGate />
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <div className="main-wrap">
        <header className="topbar">
          {/* Every sport we track, from every page (Mike, Dec 29). */}
          <SportsDeskMenu>
            {[
              ...liveSports().map((key) => ({ key, href: SPORTS[key].home, label: SPORTS[key].label, sub: SPORTS[key].name === SPORTS[key].label ? `${SPORTS[key].label} desk` : SPORTS[key].name, current: pageSport === key })),
              { key: "soccer" as const, href: "/soccer", label: "Soccer", sub: "Every league we track", current: soccer },
              { key: "ufc" as const, href: "/ufc", label: "UFC", sub: "Fight cards", current: ufc },
              { key: "boxing" as const, href: "/boxing", label: "Boxing", sub: "Fight cards", current: boxing },
            ].map((d) => {
              const row = (
                <Link key={d.key} href={d.href} aria-current={d.current ? "page" : undefined} data-sport={d.key}>
                  <span className="sdm-icon" aria-hidden="true"><ColorSportIcon sport={d.key} /></span>
                  <span>
                    {d.label}
                    <small>{d.sub}</small>
                  </span>
                  <ChevronRight className="sdm-go" size={18} aria-hidden="true" />
                </Link>
              );
              // NHL waits for Frank's invitation status, as its rail chip does.
              return d.key === "nhl" && pageSport !== "nhl" ? <NhlChipHold key={d.key}>{row}</NhlChipHold> : row;
            })}
          </SportsDeskMenu>
          <Link href="/" className="mobile-brand">
            <BrandMark />
            <span className="mobile-brand-name">
              VEGAS QUANT
              {/* The owner's mockups put a place line under the wordmark (burgundy only). */}
              {active === "community" ? <small className="mobile-brand-sub">The Zone</small> : deskName ? <small className="mobile-brand-sub">{deskKey === "ufc" ? "UFC Desk · Octagon Quant" : deskName}</small> : null}
            </span>
          </Link>
          <div className="breadcrumb">
            Vegas Quant <span>/</span>{" "}
            <b>
              {(
                {
                  lobby: "Home",
                  lays: "Your lays",
                  props: "Prop Finder",
                  // A page without a sport (lays, profiles) is not any one sport's desk.
                  home: pageSport
                    ? `${SPORTS[pageSport].label} desk`
                    : "Sports desk",
                  game: `${SPORTS[sport].label} games`,
                  community: "The Zone",
                  slots: "VQ Slots",
                  feed: "Published research",
                  history: "Records",
                  performance: "Performance",
                  account: "Account",
                  admin: "Publishing",
                  intelligence: "Data Intelligence",
                  methodology: "Methodology",
                  nbaresearch: "NBA research",
                  error: "Something went wrong",
                  missing: "Not found",
                  rules: "Rulebook",
                  replays: "Game replays",
                } as Record<string, string>
              )[active] || "Workspace"}
            </b>
          </div>
          {/* Its own slot, so on desktop the search sits between the centered tabs and the
              actions instead of over the tabs (Mike, Dec 29). display: contents elsewhere. */}
          {deskSearch ? <div className="desk-search-slot">{deskSearch}</div> : null}
          <div className="top-actions">
            {/* Let's Sweat left the header (Mike, Dec 28). */}
            <InstallApp />
            <UpdateInbox />
            <span className="desktop">Research desk</span>
            <AccountLink />
          </div>
        </header>
        {/* The Zone filters by sport inside its own feed, so it carries no second sport row. */}
        {!lobby && active !== "community" && (
          <nav
            className="sport-switch sports-rail"
            aria-label="Sport selection"
            data-swipe-tabs
            data-no-tab-swipe={deskSearch ? true : undefined}
          >
            {liveSports().map((key) => {
              const chip = (
                <Link
                  key={key}
                  href={chipHref(key)}
                  aria-current={pageSport === key ? "page" : undefined}
                  aria-label={SPORTS[key].name}
                  className={pageSport === key ? "selected" : ""}
                  data-sport={key}
                >
                  <SportIcon
                    sport={
                      key === "ncaab" && SportIcon === ColorSportIcon
                        ? "nba"
                        : key
                    }
                    className="sports-rail-icon"
                  />
                  {SPORTS[key].label}
                </Link>
              );
              // Frank's surprise is NHL itself: its chip waits for his invitation status.
              return key === "nhl" && pageSport !== "nhl" ? (
                <NhlChipHold key={key}>{chip}</NhlChipHold>
              ) : (
                chip
              );
            })}
            {/* Soccer sits beside the sports on every desk, as it does on Home (Mike, Dec 9). */}
            <Link
              href="/soccer"
              aria-current={soccer ? "page" : undefined}
              aria-label="Soccer"
              className={soccer ? "selected" : ""}
              data-sport="soccer"
            >
              <SportIcon sport="soccer" className="sports-rail-icon" />
              Soccer
            </Link>
            <Link
              href="/ufc"
              aria-current={ufc ? "page" : undefined}
              aria-label="UFC"
              className={ufc ? "selected" : ""}
              data-sport="ufc"
            >
              <SportIcon sport="ufc" className="sports-rail-icon" />
              UFC
            </Link>
            <Link
              href="/boxing"
              aria-current={boxing ? "page" : undefined}
              aria-label="Boxing"
              className={boxing ? "selected" : ""}
              data-sport="boxing"
            >
              <SportIcon sport="boxing" className="sports-rail-icon" />
              Boxing
            </Link>
            {deskContext}
            {sport === "nba" && active !== "home" ? (
              <span>{active === "feed" ? "Legs we like" : "NBA research"}</span>
            ) : null}
          </nav>
        )}
        <main id="main-content" tabIndex={-1}>
          {children}
          <footer className="vq-footer">
            <p>
              <ShieldCheck size={14} aria-hidden="true" />
              <span>
                <b>Process over outcome.</b>{" "}
                {sport === "nfl"
                  ? "Sports research and community, not a sportsbook. No wager or profit is guaranteed."
                  : `Research, not a sportsbook or a guarantee: ${SPORTS[sport].label} selections publish only after the data is verified, and a pass is a valid decision.`}{" "}
                {sport === "ncaab"
                  ? "Some states restrict wagering on in-state college teams. "
                  : ""}
                21+.
              </span>
            </p>
            <nav className="vq-footer-links" aria-label="Help and legal">
              <Link href="/methodology">Methodology</Link>
              <Link href="/about">About</Link>
              <Link href="/faq">FAQs</Link>
              <Link href="/support">Support</Link>
              <Link href="/privacy">Privacy</Link>
              <Link href="/terms">Terms</Link>
              <Link href="/responsible-play">Responsible play</Link>
            </nav>
            <p>
              Vegas Quant is an independent sports analytics platform and is not
              affiliated with, sponsored by, or endorsed by any league, team, or
              player. Third-party trademarks belong to their respective owners.
            </p>
            <small>
              © {new Date().getFullYear()} JourneyBuilt, LLC. Vegas Quant is a
              product of JourneyBuilt, LLC.
            </small>
          </footer>
        </main>
        <nav className="mobile-nav" aria-label="Main navigation">
          <TabScrub />
          <Link
            aria-current={lobby ? "page" : undefined}
            className={lobby ? "active" : ""}
            href="/"
          >
            <LayoutDashboard size={19} />
            Home
          </Link>
          <Link
            aria-current={active === "community" ? "page" : undefined}
            className={`vq-zone-nav ${active === "community" ? "active" : ""}`}
            href={community}
          >
            <span className="vq-zone-nav-icon" aria-hidden="true">
              <Users size={19} />
              <i />
            </span>
            The Zone
          </Link>
          {/* Lays left the primary tabs (Mike, Dec 28). Saved, tailed and built lays stay at
              /parlays, reached from Account, the research desks and every prop row. */}
          <AdminOnly>
            <Link
              className={
                ["history", "performance"].includes(active) ? "active" : ""
              }
              aria-current={
                ["history", "performance"].includes(active) ? "page" : undefined
              }
              href={records}
              // Owner-only: marked so an owner's view never reads as a member feature.
              data-owner="true"
              aria-label="Records, owner only"
              title="Owner only"
            >
              <History size={19} />
              Records
            </Link>
          </AdminOnly>
          <Link
            className={active === "account" ? "active" : ""}
            aria-current={active === "account" ? "page" : undefined}
            href="/membership"
          >
            <LockKeyhole size={19} />
            Account
          </Link>
        </nav>
      </div>
    </div>
  );
}
export function SourceLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return /^https?:\/\//.test(href) ? (
    <a className="source-link" href={href} target="_blank" rel="noreferrer">
      {children}
      <ArrowUpRight size={13} />
    </a>
  ) : (
    <span className="muted">{href}</span>
  );
}

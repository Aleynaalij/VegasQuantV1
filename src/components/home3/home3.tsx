"use client";
import { gameStartLabel } from "@/components/game-start-label";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Flame,
  Gauge,
  Lock,
  Radio,
  Search,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { Game } from "@/lib/domain";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import { createHomeReadGate } from "@/lib/home3-read-gate";
import { burgundyPropHref } from "@/lib/burgundy-preview";
import { SPORTS, liveSports, type Sport } from "@/lib/sports";
import SportLogo from "@/components/sport/sport-logo";
import { useBoardPrices, type Price } from "./board-prices";
import { homeMoneylines } from "@/lib/sport-page";
import { useTonightSchedules } from "@/lib/use-tonight-schedules";
import { divisionOneMatchup } from "@/lib/ncaab-division-one";
import { startLabel, statusLabel } from "@/lib/vq-tonight";
import { isLiveSport, type LiveGame, type LiveSport } from "@/lib/live-scores";
import { loadSlate, type Slate } from "@/lib/nba-tonight";
import { buildPropRows, type PropRow } from "@/lib/nba-props";
import { nbaWhen } from "@/lib/nba-home";
import {
  board,
  leanSide,
  greeting,
  selectHeadliner,
  playerLineSnapshots,
  heat,
  hotStreaks,
  odds,
  tally,
  tickerItems,
  topGaps,
  boardPreview,
  boardScore, boardStatus, livePeriod, boardPregame, boardPriceCurrent, boardPriceLastSeen,
  type BoardRow,
} from "@/lib/home3";
import SectionBoundary from "@/components/section-boundary";
import SportIcon from "./home-sport-mark";
import OutlineSportIcon from "@/components/sport-icon";
import { NhlChipHold } from "@/components/frank-anniversary-gate";
import { useNhlScorerBoard } from "@/lib/use-nhl-scorer-board";
import { scorerCards } from "@/lib/nhl-scorer-cards";
import { projectionFor } from "@/lib/nhl-projection";
import { useNhlProjection } from "@/lib/use-nhl-projection";
import { faceFor, faceInitials } from "@/lib/zone-faces";
import HeadlineHero from "./headline-hero";
import { useSoccerFeed } from "@/lib/use-soccer-feed";
import { matchProps, matchState } from "@/lib/soccer-desk";
import { soccerCards } from "@/lib/soccer-player-cards";
import { sized } from "@/lib/home-headlines";
import PodcastHero, { type PodcastClip } from "./podcast-hero";
import NewsTicker from "./news-ticker";
import { HeaderSlot, LiveFeedPill, QuantumDesks } from "./quantum-desks";
import "./home-terminal.css";
import TeamBadge, { badgeText as badgeTextFor } from "@/components/team-badge";
import "./home3.css";
import "./home-redesign.css";
import "./home-podcast.css";

const HomeDealer = dynamic(() => import("@/components/home2/home-dealer"));
const SoccerPlayerRail = dynamic(
  () => import("@/components/sport/soccer-player-rail"),
);
const NhlPlayerRail = dynamic(
  () => import("@/components/sport/nhl-player-rail"),
);

const boardStart = (g: BoardRow) =>
  g.tbd ? startLabel(g) : gameStartLabel(g.start);

type Schedule = { games: Game[]; unavailable: boolean };
export type Home3Props = {
  zoneHref?: string;
  burgundyPreview?: boolean;
  clip?: PodcastClip | null;
  clips?: readonly PodcastClip[];
} & (
  | { schedule: Promise<Schedule>; nflGames?: never; nflUnavailable?: never }
  | { schedule?: never; nflGames: Game[]; nflUnavailable?: boolean }
);

const SHORT = { player_points: "PTS", player_rebounds: "REB" } as const;
const time = (iso: string) =>
  nbaWhen(iso, { hour: "numeric", minute: "2-digit" });

/** The server's desk read can fail on a cold start; the browser retries it once with the session. */
const pendingGames: Game[] = [];
function useNflGames(schedule: Promise<Schedule>) {
  const [result, setResult] = useState<{
    source: Promise<Schedule>;
    data: Schedule;
  } | null>(null);
  useEffect(() => {
    let active = true;
    void (async () => {
      const data = await schedule;
      if (!active) return;
      setResult({ source: schedule, data });
      if (!data.unavailable) return;
      try {
        const r = await supabase.rpc("desk_data");
        const games = (r.data as { games?: Game[] } | null)?.games;
        if (active && !r.error && Array.isArray(games))
          setResult({ source: schedule, data: { games, unavailable: false } });
      } catch {
        /* Keep the unavailable notice while other sports load. */
      }
    })();
    return () => {
      active = false;
    };
  }, [schedule]);
  const current = result?.source === schedule ? result.data : null;
  return {
    games: current?.games ?? pendingGames,
    failed: current?.unavailable ?? false,
    loading: !current,
  };
}

/** Live scores for every live sport, refreshed every 45s while the page is visible. */
function useLiveScores() {
  const [scores, setScores] = useState<{
    live: Partial<Record<LiveSport, LiveGame[]>>;
    retrievedAt: Partial<Record<LiveSport, number>>;
  }>({ live: {}, retrievedAt: {} });
  useEffect(() => {
    let active = true;
    const sports = liveSports().filter(isLiveSport);
    let readGeneration = 0;
    const read = () => {
      if (document.visibilityState === "hidden") return;
      const request = ++readGeneration;
      // A slow scoreboard must not delay a different sport's update.
      sports.forEach(async (sport) => {
        try {
          const r = await fetch(`/api/live?sport=${sport}`, {
            cache: "no-store",
          });
          const body = r.ok ? await r.json() : null;
          if (!active || request !== readGeneration) return;
          const games = Array.isArray(body?.games) ? body.games : [];
          const observed = Date.parse(body?.retrievedAt ?? "");
          setScores((prev) => {
            if (
              Number.isFinite(observed) &&
              observed < (prev.retrievedAt[sport] ?? 0)
            )
              return prev;
            const retrievedAt = { ...prev.retrievedAt };
            if (Number.isFinite(observed)) retrievedAt[sport] = observed;
            else delete retrievedAt[sport];
            return { live: { ...prev.live, [sport]: games }, retrievedAt };
          });
        } catch {
          // Preserve the prior observation and its original timestamp on network failure.
        }
      });
    };
    void read();
    const timer = setInterval(read, 45000);
    document.addEventListener("visibilitychange", read);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, []);
  return scores;
}

export type Edges = {
  state: "loading" | "ready" | "error";
  member: boolean;
  rows: PropRow[];
  /** When the rows were last built; the rails filter on this clock. */
  now: number;
};
/**
 * Tonight's NBA prop rows, the same reads and math as Prop Finder. Like Prop Finder, lines refresh
 * quietly every 15 minutes while Home is on screen, and the clock ticks every minute so a quote that
 * ages past an hour, or a game that tips off, drops out of the rails even if a refresh fails.
 */
function emptyEdges(state: Edges["state"]): Edges {
  return { state, member: false, rows: [], now: Date.now() };
}
function useEdges() {
  const [edges, setEdges] = useState<Edges>(() => emptyEdges("loading"));
  const slate = useRef<{ member: boolean; data: Slate } | null>(null);
  useEffect(() => {
    const gate = createHomeReadGate();
    const rebuild = () => {
      const s = slate.current;
      if (!s) return;
      const now = Date.now();
      setEdges({
        state: "ready",
        member: s.member,
        rows: buildPropRows(s.data, now),
        now,
      });
    };
    const load = async (current: () => boolean) => {
      if (!current()) return;
      try {
        // The membership check and the slate's public reads run side by side; only the member-only
        // reads inside loadSlate wait for the answer.
        const membership = Promise.resolve(
          supabase.rpc("membership_status"),
        ).then(
          (a) => !a.error && a.data?.allowed === true,
          () => false,
        );
        void membership.then((member) => {
          if (!current() || member || !slate.current?.member) return;
          slate.current = null;
          setEdges(emptyEdges("loading"));
        });
        const [data, member] = await Promise.all([
          loadSlate(membership, undefined, supabase, false, undefined, true),
          membership,
        ]);
        if (!current()) return;
        slate.current = { member, data };
        rebuild();
      } catch {
        if (!current()) return;
        slate.current = null;
        setEdges(emptyEdges("error"));
      }
    };
    void load(gate.begin());
    let fetchedAt = Date.now();
    const unsubscribe = onUserChange(() => {
      const current = gate.begin();
      slate.current = null;
      setEdges(emptyEdges("loading"));
      fetchedAt = Date.now();
      // Release the SDK auth callback before issuing any further SDK request.
      setTimeout(() => void load(current), 0);
    });
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      rebuild();
      if (Date.now() - fetchedAt >= 15 * 60000) {
        fetchedAt = Date.now();
        void load(gate.begin());
      }
    };
    const timer = setInterval(tick, 60000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      gate.stop();
      unsubscribe();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return edges;
}

/** A first name for the greeting: only the current member's Zone username. */
function useName() {
  const [name, setName] = useState("");
  useEffect(() => {
    const gate = createHomeReadGate();
    const load = async (current: () => boolean) => {
      if (!current()) return;
      try {
        const { data } = await supabase.auth.getUser();
        if (!current() || !data.user) return;
        const p = await supabase
          .from("community_profiles")
          .select("username")
          .eq("user_id", data.user.id)
          .maybeSingle();
        if (current() && !p.error && p.data?.username) setName(p.data.username);
      } catch {
        /* greeting without a name */
      }
    };
    void load(gate.begin());
    const unsubscribe = onUserChange((id) => {
      const current = gate.begin();
      setName("");
      if (id) setTimeout(() => void load(current), 0);
    });
    return () => {
      gate.stop();
      unsubscribe();
    };
  }, []);
  return name;
}

function Face({
  id,
  name,
  size = "sm",
}: {
  id: string;
  name: string;
  size?: "sm" | "hero";
}) {
  // Sized ESPN render first: the full PNG is ~1000px and can arrive cut off on a phone
  // connection. If the resizer fails, try the full file once, then fall back to initials.
  const full = `https://a.espncdn.com/i/headshots/nba/players/full/${id}.png`;
  const [w, h] = size === "hero" ? [350, 254] : [96, 70];
  const [src, setSrc] = useState(() => sized(full, w * 2, h * 2));
  const [failed, setFailed] = useState(false);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("");
  return (
    <span className={`h3-face h3-face-${size}`} aria-hidden="true">
      {failed ? (
        <span>{initials}</span>
      ) : (
        <img
          src={src}
          alt=""
          width={w}
          height={h}
          loading={size === "hero" ? "eager" : "lazy"}
          decoding="async"
          onError={() => (src === full ? setFailed(true) : setSrc(full))}
        />
      )}
    </span>
  );
}

function Strip({ r, over }: { r: PropRow; over: boolean }) {
  const last = r.games.slice(0, 10).reverse();
  return (
    <span className="h3-strip" aria-hidden="true">
      {last.map((g, i) => (
        <i key={i} className={g.over === over ? "hit" : "miss"} />
      ))}
    </span>
  );
}

function opponentLine(r: PropRow) {
  const team =
    (r.home ? r.game.home_abbreviation : r.game.away_abbreviation) ||
    r.player.team.slice(0, 3).toUpperCase();
  return `${team} ${r.home ? "vs" : "@"} ${r.opponent} · ${time(r.game.tipoff)}`;
}

function propHref(row: PropRow, verifiedDestination: boolean) {
  return verifiedDestination
    ? burgundyPropHref(row.trend.player, row.game.id, row.trend.market)
    : `/parlays?q=${encodeURIComponent(row.trend.player)}`;
}

/** One prop in the swipe deck: face on top, the pick, our projection against the line, recent form. */
function EdgeCard({
  r,
  rank,
  burgundyPreview,
}: {
  r: PropRow;
  rank: number;
  burgundyPreview: boolean;
}) {
  const s = leanSide(r);
  const h = heat(s.gap, r.trend.line);
  return (
    <Link className={`h3-edge heat-${h}`} href={propHref(r, burgundyPreview)}>
      <div className="h3-edge-top">
        <span className="h3-rank">#{rank}</span>
        <Face id={r.player.athlete_id} name={r.trend.player} />
        {s.gap != null && (
          <span className="h3-chance">
            {s.gap}
            <small>{s.over ? "over" : "under"}</small>
          </span>
        )}
      </div>
      <div className="h3-edge-head">
        <b>{r.trend.player}</b>
        <small>{opponentLine(r)}</small>
      </div>
      <div className="h3-pick">
        <span className={s.over ? "h3-o" : "h3-u"}>
          {s.over ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
          {s.over ? "Over" : "Under"}
        </span>
        <b>{r.trend.line}</b>
        <span>{SHORT[r.trend.market]}</span>
        <em>{odds(s.price)}</em>
      </div>
      <div className="h3-form">
        <Strip r={r} over={s.over} />
        {s.hits != null && (
          <small>
            {s.hits}/{s.n} last {s.n}
          </small>
        )}
      </div>
      <div className="h3-edge-foot">
        {s.projection != null && (
          <span>
            Proj. <b>{s.projection}</b>
          </span>
        )}
        {s.best && (
          <span>
            {s.best.book} <b>{odds(s.best.price)}</b>
          </span>
        )}
      </div>
    </Link>
  );
}

function SectionHead({
  id,
  eyebrow,
  icon,
  title,
  link,
}: {
  id: string;
  eyebrow: string;
  icon?: ReactNode;
  title: ReactNode;
  link?: { href: string; label: string };
}) {
  return (
    <div className="h3-heading">
      <div>
        <span className="h3-eyebrow">
          {icon} {eyebrow}
        </span>
        <h2 id={id}>{title}</h2>
      </div>
      {link && (
        <Link href={link.href}>
          {link.label} <ArrowUpRight size={15} />
        </Link>
      )}
    </div>
  );
}

function lineSeen(observed: number) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(observed);
}

function EdgeRail({
  edges,
  now,
  burgundyPreview,
}: {
  edges: Edges;
  now: number;
  burgundyPreview: boolean;
}) {
  const top = useMemo(
    () => (edges.member ? topGaps(edges.rows, now) : []),
    [edges.member, edges.rows, now],
  );
  const snapshots = useMemo(() => {
    if (!edges.member || (!burgundyPreview && top.length)) return [];
    const distinct = new Set(top.map((row) => String(row.player.athlete_id)));
    return playerLineSnapshots(
      edges.rows.filter((row) => !distinct.has(String(row.player.athlete_id))),
      now,
      Math.max(0, 8 - top.length),
    );
  }, [edges.member, edges.rows, now, top, burgundyPreview]);
  const bookCount = edges.member ? edges.rows.length : 0;
  return (
    <section className="h3-section" aria-labelledby="h3-edges-title">
      <SectionHead
        id="h3-edges-title"
        icon={<Sparkles size={13} />}
        eyebrow="NBA · tonight"
        title={
          <>
            <span>Projection</span> vs the line
          </>
        }
        link={{
          href: "/parlays",
          label: bookCount ? `${bookCount} book lines` : "Prop Finder",
        }}
      />
      {edges.state === "loading" && (
        <div className="h3-rail g-rail" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h3-edge h3-skeleton" />
          ))}
        </div>
      )}
      {edges.state === "error" && (
        <p className="h3-quiet">
          Props didn&rsquo;t load. <Link href="/parlays">Open Prop Finder</Link>
        </p>
      )}
      {edges.state === "ready" && !edges.member && (
        <Link className="h3-locked" href="/membership">
          <Lock size={18} />
          <span>
            <b>Tonight&rsquo;s props are for members</b>
            <small>
              Our projection against every line, the best price across books and
              every hit rate.
            </small>
          </span>
          <ArrowUpRight size={16} />
        </Link>
      )}
      {edges.state === "ready" &&
        edges.member &&
        !top.length &&
        !snapshots.length && (
          <p className="h3-quiet">
            No players with a usable line snapshot right now.{" "}
            <Link href="/parlays">See every prop</Link>
          </p>
        )}
      {top.length > 0 && (
        <div className="h3-rail g-rail" aria-label="Projected props">
          {top.map((r, i) => (
            <EdgeCard
              key={r.key}
              r={r}
              rank={i + 1}
              burgundyPreview={burgundyPreview}
            />
          ))}
        </div>
      )}
      {snapshots.length > 0 && (
        <>
          <p className="h3-quiet">
            {top.length
              ? "More players · last recorded FanDuel lines, not current projections."
              : "No current projections to show. Here are the last recorded FanDuel lines."}
          </p>
          <div
            className="h3-rail g-rail"
            aria-label="Last recorded player lines"
          >
            {snapshots.map(({ row, observed }) => (
              <Link
                key={row.key}
                className="h3-edge h3-snapshot"
                href={propHref(row, burgundyPreview)}
              >
                <div className="h3-edge-top">
                  <Face id={row.player.athlete_id} name={row.trend.player} />
                </div>
                <div className="h3-edge-head">
                  <b>{row.trend.player}</b>
                  <small>{opponentLine(row)}</small>
                </div>
                <div className="h3-pick">
                  <b>{row.trend.line}</b>
                  <span>{SHORT[row.trend.market]}</span>
                </div>
                <small className="h3-snapshot-source">
                  FanDuel · recorded {lineSeen(observed)}
                </small>
              </Link>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/** Start secondary reads near the viewport, with a fallback for idle readers and find-in-page. */
function BelowFold({ children }: { children: ReactNode }) {
  const marker = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!marker.current || typeof IntersectionObserver === "undefined") {
      setReady(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) reveal();
      },
      { rootMargin: "300px" },
    );
    const timer = window.setTimeout(reveal, 1200);
    function cleanup() {
      observer.disconnect();
      window.clearTimeout(timer);
    }
    function reveal() {
      cleanup();
      setReady(true);
    }
    observer.observe(marker.current);
    return cleanup;
  }, []);
  return ready ? <>{children}</> : <div ref={marker} aria-hidden="true" />;
}

/** NHL goal scorers with faces, members only; nothing at all when no card has a price to show. */
function NhlScorerSection() {
  const { member, rows, failed, now } = useNhlScorerBoard();
  if (!member || !scorerCards(rows, now, failed).length) return null;
  return (
    <section className="h3-section" aria-labelledby="h3-nhl-scorers-title">
      <SectionHead
        id="h3-nhl-scorers-title"
        icon={<Sparkles size={13} />}
        eyebrow="NHL · goal scorers"
        title={
          <>
            <span>NHL</span> anytime goal prices
          </>
        }
        link={{ href: "/nhl?tab=scorers", label: "Every skater" }}
      />
      <NhlPlayerRail rows={rows} now={now} failed={failed} limit={10} />
    </section>
  );
}

/** Premier League player prices with faces, members only; nothing at all without a priced card. */
function SoccerSection() {
  const { page, quotes, now } = useSoccerFeed();
  const cards = useMemo(() => {
    if (!page?.access) return [];
    const games = page.games.filter(
      (g) =>
        g.sport === "soccer" &&
        !g.start_time_tbd &&
        matchState(g, now) === "upcoming",
    );
    return soccerCards(
      games,
      new Map(games.map((g) => [g.id, matchProps(quotes, g.id, now)])),
      10,
    );
  }, [page, quotes, now]);
  if (!cards.length) return null;
  return (
    <section className="h3-section" aria-labelledby="h3-soccer-title">
      <SectionHead
        id="h3-soccer-title"
        icon={<Sparkles size={13} />}
        eyebrow="Premier League · goal scorers"
        title={
          <>
            <span>Premier League</span> anytime goal prices
          </>
        }
        link={{ href: "/soccer", label: "Every match" }}
      />
      <SoccerPlayerRail cards={cards} />
    </section>
  );
}

/** Keep one hero slot and let its content change as the available research changes. */
function Headliner({
  edges,
  rows,
  now,
  zoneHref,
  burgundyPreview,
  scoreTimes,
}: {
  edges: Edges;
  rows: BoardRow[];
  now: number;
  zoneHref: string;
  burgundyPreview: boolean;
  scoreTimes: Partial<Record<Sport, number>>;
}) {
  const choice = useMemo(
    () =>
      selectHeadliner(
        edges.member ? edges.rows : [],
        rows,
        now,
        burgundyPreview ? scoreTimes : undefined,
      ),
    [edges.member, edges.rows, rows, now, burgundyPreview, scoreTimes],
  );
  // Props load a beat after the game board. Hold the slot until they arrive so a game card
  // never flashes in first and is then replaced by the player.
  if (edges.state === "loading") {
    return (
      <div
        className="h3-headliner h3-hl-loading"
        data-headliner="loading"
        aria-busy="true"
      >
        <span className="h3-eyebrow">
          <Sparkles size={13} aria-hidden="true" /> Tonight&rsquo;s headliner
        </span>
      </div>
    );
  }
  const shownGame = choice.kind === "score" ? choice.matchup : null;
  if (shownGame?.live) {
    const live = shownGame.phase === "live";
    const retrieval = scoreTimes[shownGame.sport];
    const hasGameDestination = /^\/(?:matchups|[^/]+\/games)\/[^/]+/.test(
      shownGame.href,
    );
    return (
      <Link
        className="h3-headliner h3-score-headliner"
        data-headliner={live ? "live" : "final"}
        href={shownGame.href}
      >
        <span className="h3-eyebrow">
          {live ? "Live now" : "Final score"} · {SPORTS[shownGame.sport].label}
        </span>
        <div className="h3-score-hero-board">
          <span>
            <b>{shownGame.live.away.score}</b> {shownGame.away}
          </span>
          <span>
            <b>{shownGame.live.home.score}</b> {shownGame.home}
          </span>
        </div>
        <div className="h3-hl-foot">
          <span className="h3-hl-action">
            {hasGameDestination
              ? live
                ? "Open Game Room"
                : "View game result"
              : `Open ${SPORTS[shownGame.sport].label} desk`}
          </span>
          <small>
            {shownGame.live.detail || (live ? "Live score" : "Final")}
            {live && retrieval != null && <> · Updated {lineSeen(retrieval)}</>}
          </small>
        </div>
      </Link>
    );
  }
  const prop = choice.kind === "prop" ? choice : null;
  const snapshot = choice.kind === "snapshot" ? choice : null;
  const player = prop?.row ?? snapshot?.row;
  const game = choice.kind === "game" ? choice.matchup : null;
  const side = prop && leanSide(prop.row);
  const href = player
    ? propHref(player, burgundyPreview)
    : (game?.href ?? zoneHref);
  const action = snapshot
    ? "Open Prop Finder"
    : game
      ? "Open Game Hub"
      : "Explore The Zone";
  return (
    <Link className="h3-headliner" href={href} data-headliner={choice.kind}>
      <span className="h3-hl-glow" aria-hidden="true" />
      <span className="h3-eyebrow">
        <Sparkles size={13} aria-hidden="true" /> Tonight&rsquo;s headliner
      </span>
      {player ? (
        <Face
          key={player.player.athlete_id}
          id={player.player.athlete_id}
          name={player.trend.player}
          size="hero"
        />
      ) : (
        <span className="h3-hl-art" aria-hidden="true">
          {game ? <OutlineSportIcon sport={game.sport} /> : <Sparkles />}
        </span>
      )}
      <div className="h3-hl-body">
        {prop && side ? (
          <>
            <small>{opponentLine(prop.row)}</small>
            <b>
              <span>{prop.row.trend.player}</span>{" "}
              {side.over ? "Over" : "Under"} {prop.row.trend.line}{" "}
              {SHORT[prop.row.trend.market]}
            </b>
            <p>
              {prop.story.form} {prop.story.case}
            </p>
          </>
        ) : snapshot ? (
          <>
            <small>{opponentLine(snapshot.row)} · Last recorded line</small>
            <b>
              <span>{snapshot.row.trend.player}</span> {snapshot.row.trend.line}{" "}
              {SHORT[snapshot.row.trend.market]}
            </b>
            <p>
              FanDuel · recorded {lineSeen(snapshot.observed)}. No current
              projection.
            </p>
          </>
        ) : game ? (
          <>
            <small>
              {SPORTS[game.sport].label} ·{" "}
              {game.phase === "live"
                ? burgundyPreview
                  ? "Last reported in progress"
                  : "Live now"
                : boardStart(game)}
            </small>
            <b>
              {game.away} at {game.home}
            </b>
            <p>See matchup details and available research.</p>
          </>
        ) : (
          <>
            <small>Vegas Quant research</small>
            <b>From The Dealer</b>
            <p>Catch up on the latest published research in The Zone.</p>
          </>
        )}
      </div>
      <div className="h3-hl-foot">
        {prop && side ? (
          <>
            <span className="h3-hl-gap">
              {prop.story.gap}
              <small>{side.over ? "over the line" : "under the line"}</small>
            </span>
            <Strip r={prop.row} over={side.over} />
          </>
        ) : (
          <span className="h3-hl-action">{action}</span>
        )}
        <span className="h3-hl-go" aria-hidden="true">
          <ArrowUpRight size={18} />
        </span>
      </div>
    </Link>
  );
}

function StreakRail({
  rows,
  now,
  burgundyPreview,
}: {
  rows: PropRow[];
  now: number;
  burgundyPreview: boolean;
}) {
  const hot = useMemo(() => hotStreaks(rows, now), [rows, now]);
  if (!hot.length) return null;
  return (
    <section className="h3-section" aria-labelledby="h3-fire-title">
      <SectionHead
        id="h3-fire-title"
        icon={<Flame size={13} />}
        eyebrow="Active streaks"
        title={
          burgundyPreview ? (
            "Recent player form"
          ) : (
            <>
              <span>On</span> fire
            </>
          )
        }
      />
      <div className="h3-fire g-rail">
        {hot.map((r) => {
          const over = r.streak > 0;
          return (
            <Link
              key={r.key}
              href={propHref(r, burgundyPreview)}
              className={over ? "over" : "under"}
            >
              <Face id={r.player.athlete_id} name={r.trend.player} />
              <span>
                <b>{r.trend.player}</b>
                <small>
                  {Math.abs(r.streak)} straight {over ? "overs" : "unders"} ·{" "}
                  {SHORT[r.trend.market]} {r.trend.line}
                </small>
              </span>
              <span className="h3-flame" aria-hidden="true">
                <Flame size={14} />
                {Math.abs(r.streak)}
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function score(g: BoardRow, side: "away" | "home") {
  return boardScore(g, side);
}

/** Live and next games as a swipe row of glass cards. */
function Ticker({ rows }: { rows: BoardRow[] }) {
  const items = tickerItems(rows);
  if (!items.length) return null;
  return (
    <nav className="h3-ticker g-rail" aria-label="Live and next games">
      {items.map((g) => {
        const a = score(g, "away"),
          h = score(g, "home");
        return (
          <Link
            key={`${g.sport}:${g.id}`}
            href={g.href}
            className={g.phase === "live" ? "live" : ""}
            data-sport={g.sport}
          >
            <span className="h3-tick-top">
              <span className="h3-tick-sport">
                <OutlineSportIcon sport={g.sport} />
                {SPORTS[g.sport].label}
              </span>
              {g.phase === "live" ? (
                <span className="h3-live">
                  <i aria-hidden="true" /> {boardStatus(g, Date.now())}
                </span>
              ) : (
                <span>{boardStart(g)}</span>
              )}
            </span>
            <span
              className={`h3-tick-team ${a != null && h != null && a > h ? "lead" : ""}`}
            >
              <b>{g.live?.away.abbreviation || g.away}</b>
              <em>{a ?? ""}</em>
            </span>
            <span
              className={`h3-tick-team ${a != null && h != null && h > a ? "lead" : ""}`}
            >
              <b>{g.live?.home.abbreviation || g.home}</b>
              <em>{h ?? ""}</em>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

/** The tools that used to live in a side rail: one swipe row of glass tiles. */
const TOOLS: {
  href: string;
  label: string;
  icon: typeof Target;
  hot?: boolean;
}[] = [
  // Prop Finder is Build a Lay: the same ranked rows, with add-to-slip (Mike, Dec 4).
  { href: "/parlays", label: "Prop Finder", icon: Target, hot: true },
  { href: "/vegas-fear", label: "Fear Index", icon: Gauge },
];

function SportChips({ fearFirst = false }: { fearFirst?: boolean }) {
  return (
    <nav className="h3-sports g-rail" aria-label="Sports">
      {fearFirst && (
        <Link href="/vegas-fear" className="h3-sport h3-fear">
          <Gauge size={18} aria-hidden="true" />
          <span>Fear Index</span>
        </Link>
      )}
      {liveSports().map((s) => {
        const link = (
          <Link
            key={s}
            href={SPORTS[s].home}
            className="h3-sport"
            data-sport={s}
          >
            <SportIcon sport={s} />
            <span>{SPORTS[s].label}</span>
          </Link>
        );
        // Frank's surprise is NHL itself: its link waits for his invitation, as the sport chips do.
        return s === "nhl" ? <NhlChipHold key={s}>{link}</NhlChipHold> : link;
      })}
      {/* Premier League desk: fixtures and FanDuel prices on the shared sports feed (Mike, Dec 8). */}
      <Link href="/soccer" className="h3-sport" data-sport="soccer">
        <SportIcon sport="soccer" />
        <span>Soccer</span>
      </Link>
      {/* UFC desk: cards, every book's lines and live fight odds (Mike, Dec 12: "the ufc tab is not on the home page"). */}
      <Link href="/ufc" className="h3-sport" data-sport="ufc">
        <SportIcon sport="ufc" />
        <span>UFC</span>
      </Link>
      {/* Boxing desk: every bout the books list, pregame and live fight odds (Mike, Dec 12). */}
      <Link href="/boxing" className="h3-sport" data-sport="boxing">
        <SportIcon sport="boxing" />
        <span>Boxing</span>
      </Link>
    </nav>
  );
}

function ToolRail() {
  return (
    <nav className="h3-tools g-rail" aria-label="Tools">
      {TOOLS.map(({ href, label, icon: Icon, hot }) => (
        <Link key={href} href={href} className={hot ? "hot" : ""}>
          <span className="h3-tool-icon">
            <Icon size={20} aria-hidden="true" />
          </span>
          <span>{label}</span>
        </Link>
      ))}
    </nav>
  );
}

/**
 * One game on the podcast-first board: original badges, the matchup, its time and league, and on
 * the right a retained source-observed price for members, else neutral unverified state (live and final read on the left).
 * No EV or win chance is shown: none is verified for a whole game yet.
 */
function PodcastFirstRow({
  g,
  price,
  member,
}: {
  g: BoardRow;
  price: Price | undefined;
  member: boolean;
}) {
  const a = score(g, "away"),
    h = score(g, "home");
  const pregame = boardPregame(g, Date.now());
  const priced = member && price != null && boardPriceCurrent(g, price, Date.now());
  const when = boardStatus(g, Date.now());
  const period = livePeriod(g);
  return (
    // Mike, Dec 29: a game opens its sport's desk; the member picks the game from there.
    <Link href={SPORTS[g.sport].home} className={`hp-game ${g.phase}`} aria-label={`${g.away} vs ${g.home} · open the ${SPORTS[g.sport].label} desk`}>
      {/* One emblem per row, as in the owner's mockup: the team the shown price is for. */}
      <span className="hp-badges">
        <svg className="hp-hex" viewBox="0 0 48 52" aria-hidden="true">
          <path d="M24 1.5 45.5 13.75v24.5L24 50.5 2.5 38.25v-24.5Z" />
          <path d="M24 5.5 42 15.75v20.5L24 46.5 6 36.25v-20.5Z" />
        </svg>
        <TeamBadge name={g.away} abbr={g.awayAbbr} sport={g.sport} espnId={g.awayId} size={28} />
      </span>
      <span className="hp-game-main">
        <b className="hp-matchup">
          <span>{g.away}</span>
          {a != null && h != null ? (
            <span className="hp-score">
              {" "}
              {a} – {h}{" "}
            </span>
          ) : (
            <span className="hp-vs"> vs </span>
          )}
          <span>{g.home}</span>
        </b>
        <small>
          {g.phase === "live" ? (
            <span className="h3-live">
              <i aria-hidden="true" /> {boardStatus(g, Date.now())}
            </span>
          ) : (
            when
          )}{" "}
          · {SPORTS[g.sport].label}
        </small>
      </span>
      <span className="hp-side">
        {g.phase === "live" ? (
          // Mike, Dec 29: in-progress rows carry a compact LIVE pill on the right, balancing the
          // price pills on upcoming rows.
          <span className="hp-live-pill">
            <i aria-hidden="true" />
            LIVE{period ? ` · ${period}` : ""}
          </span>
        ) : priced ? (
          <span
            className="hp-price"
            title={`FanDuel · ${g.away} moneyline · Last seen ${lineSeen(price.observed)} · ${Math.round(price.probability * 100)}% implied probability without vig · not a live offer`}
          >
            <b>
              {g.awayAbbr || badgeTextFor(g.away)} {odds(price.price)}
            </b>
            <small>{boardPriceLastSeen(price.observed, Date.now())}</small>
            <small>{Math.round(price.probability * 100)}% implied</small>
          </span>
        ) : member && pregame ? (
          <span className="hp-state muted">Price unverified</span>
        ) : null}
      </span>
    </Link>
  );
}

/** Desktop header search (Mike, Dec 30 mockup): the same board filter, with Cmd/Ctrl+K to focus. */
function HeaderSearch({ query, onQuery }: { query: string; onQuery: (q: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && input.current?.offsetParent) {
        e.preventDefault();
        input.current.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <HeaderSlot id="vq-home-search">
      <label className="vq-home-search">
        <Search size={16} aria-hidden="true" />
        <span className="sr-only">Search Tonight&rsquo;s Board</span>
        <input ref={input} type="search" value={query} placeholder="Search teams, leagues…" onChange={(e) => onQuery(e.target.value)} />
        <kbd aria-hidden="true">⌘K</kbd>
      </label>
    </HeaderSlot>
  );
}

function Board({
  member = false,
  prices,
  rows,
  loading,
  failed,
  podcastFirst,
}: {
  member?: boolean;
  prices?: Map<string, Price>;
  rows: BoardRow[];
  loading: string[];
  failed: string[];
  /** The podcast-first Home's board: date and counts in the heading, original team badges. */
  podcastFirst?: { dayLabel: string; member: boolean };
}) {
  const [sport, setSport] = useState<Sport | "all">("all");
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const counts = tally(rows).bySport;
  const q = query.trim().toLowerCase();
  const shown = rows.filter(
    (g) =>
      (sport === "all" || g.sport === sport) &&
      (!q || `${g.away} ${g.home} ${g.awayAbbr ?? ""} ${g.homeAbbr ?? ""} ${SPORTS[g.sport].label}`.toLowerCase().includes(q)),
  );
  const visible = boardPreview(shown, all);
  const collapsed = boardPreview(shown, false);
  const total = tally(rows);
  return (
    <section
      className="h3-section"
      aria-labelledby="h3-board-title"
      data-podcast-first={podcastFirst ? true : undefined}
    >
      {podcastFirst ? (
        <header className="hp-board-head">
          <h2 id="h3-board-title">Tonight&rsquo;s Board</h2>
          <p>
            {podcastFirst.dayLabel} · {total.games}{" "}
            {total.games === 1 ? "game" : "games total"}
            {total.live > 0 && (
              <>
                {" · "}
                <span className="hp-live-count">
                  {total.live} LIVE
                </span>
              </>
            )}
          </p>
        </header>
      ) : (
      <SectionHead
        id="h3-board-title"
        icon={<Radio size={13} />}
        eyebrow={`${liveSports()
          .map((s) => SPORTS[s].label)
          .join(" · ")} · Eastern time`}
        title={
          <>
            <span>Tonight&rsquo;s</span> Board
          </>
        }
      />
      )}
      <div
        className="h3-chips g-rail"
        role="group"
        aria-label="Filter by sport"
      >
        <button
          aria-pressed={sport === "all"}
          onClick={() => {
            setSport("all");
            setAll(false);
          }}
        >
          All <small>{rows.length}</small>
        </button>
        {liveSports().map((s) => (
          <button
            key={s}
            aria-pressed={sport === s}
            onClick={() => {
              setSport(s);
              setAll(false);
            }}
          >
            {podcastFirst ? null : <SportIcon sport={s === "ncaab" ? "nba" : s} />} {SPORTS[s].label}{" "}
            <small>{counts[s] || 0}</small>
          </button>
        ))}
      </div>
      <label className="h3-search">
        <Search size={17} aria-hidden="true" />
        <span className="sr-only">Find a team</span>
        <input
          type="search"
          value={query}
          placeholder={podcastFirst ? "Search teams, leagues…" : "Find a team"}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {podcastFirst && <HeaderSearch query={query} onQuery={setQuery} />}
      {loading.length > 0 && (
        <p className="h3-quiet" role="status">
          Loading {loading.join(", ")}…
        </p>
      )}
      {failed.length > 0 && (
        <p className="h3-quiet" role="status">
          {failed.join(", ")} schedule unavailable right now.
        </p>
      )}
      <ul className="h3-board">
        {visible.map((g) => {
          const price = prices?.get(`${g.sport}:${g.id}`);
          const a = score(g, "away"),
            h = score(g, "home");
          if (podcastFirst)
            return (
              <li key={`${g.sport}:${g.id}`}>
                <PodcastFirstRow
                  g={g}
                  price={price}
                  member={podcastFirst.member}
                />
              </li>
            );
          return (
            <li key={`${g.sport}:${g.id}`}>
              <Link href={g.href} className={`h3-game ${g.phase}`}>
                <span className="h3-game-sport" aria-hidden="true">
                  <SportLogo
                    sport={g.sport}
                    team={g.away}
                    abbreviation={g.awayAbbr}
                    espnId={g.awayId}
                    size={36}
                  />
                </span>
                <span className="h3-teams">
                  <span
                    className={a != null && h != null && a > h ? "lead" : ""}
                  >
                    {g.away}
                    {a != null && <b>{a}</b>}
                  </span>
                  <span
                    className={a != null && h != null && h > a ? "lead" : ""}
                  >
                    {g.home}
                    {h != null && <b>{h}</b>}
                  </span>
                </span>
                {/* Phones on the redesigned Home read one line per game; CSS picks the layout. */}
                <span className="h3-game-line">
                  <b>
                    {g.away}
                    {a != null && h != null ? ` ${a} – ${h} ` : " vs "}
                    {g.home}
                  </b>
                  <small>
                    {g.phase === "live" ? (
                      <span className="h3-live">
                        <i aria-hidden="true" /> {boardStatus(g, Date.now())}
                      </span>
                    ) : g.phase === "final" ? (
                      "Final"
                    ) : g.phase === "off" ? (
                      statusLabel(g.status)
                    ) : (
                      boardStatus(g, Date.now())
                    )}{" "}
                    · {SPORTS[g.sport].label}
                  </small>
                </span>
                <span className="h3-when">
                  {g.phase === "live" ? (
                    <span className="h3-live">
                      <i aria-hidden="true" /> {boardStatus(g, Date.now())}
                    </span>
                  ) : g.phase === "final" ? (
                    "Final"
                  ) : g.phase === "off" ? (
                    <span className="h3-off">{statusLabel(g.status)}</span>
                  ) : (
                    boardStatus(g, Date.now())
                  )}
                  <small>{SPORTS[g.sport].label}</small>
                </span>
                {member && price != null && boardPriceCurrent(g, price, Date.now()) ? (
                    <span
                      className="hr-price"
                      title={`FanDuel · ${g.away} moneyline · Last seen ${lineSeen(price.observed)} · ${Math.round(price.probability * 100)}% implied probability without vig · not a live offer`}
                    >
                      {g.awayAbbr || "Away"} {odds(price.price)}
                      <small>
                        {boardPriceLastSeen(price.observed, Date.now())}
                      </small>
                      <small>{Math.round(price.probability * 100)}% implied</small>
                    </span>
                  ) : member && boardPregame(g, Date.now()) ? (
                    <span className="hr-price-unverified">Price unverified</span>
                  ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
      {!visible.length && !loading.length && (
        <p className="h3-quiet">No games match.</p>
      )}
      {shown.length > collapsed.length && (
        <button
          className="h3-more"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? "Show fewer" : podcastFirst ? <>View all {shown.length} games <span aria-hidden="true">→</span></> : `Show all ${shown.length} games`}
        </button>
      )}
    </section>
  );
}

/* ---------- Home redesign (Mike, Dec 13): compact rails, spotlight, two-column desktop ---------- */

/** An NHL skater's face from the shared registry, initials when unknown or the image fails. */
function NhlFace({ name, team }: { name: string; team: string | null }) {
  const src = faceFor("nhl", name, team);
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span className="h3-face h3-face-sm" aria-hidden="true">
      {src && failed !== src ? (
        <img
          src={src}
          alt=""
          width={96}
          height={70}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(src)}
        />
      ) : (
        <span>{faceInitials(name)}</span>
      )}
    </span>
  );
}

const etClock = (t: number | string) =>
  new Date(t).toLocaleString("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  });

const etDay = (t: number | string) =>
  new Date(t).toLocaleDateString("en-US", { timeZone: "America/New_York" });
/** Tonight's games show a clock time; later ones lead with the weekday so they read apart. */
const gameWhen = (t: number | string, now: number) =>
  etDay(t) === etDay(now)
    ? etClock(t)
    : `${new Date(t).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "short" })} ${etClock(t)}`;

/** One compact NBA line: who, when, the book line, and VQ's projection with recent form. */
function LineCard({
  r,
  burgundyPreview,
}: {
  r: PropRow;
  burgundyPreview: boolean;
}) {
  const s = leanSide(r);
  return (
    <Link
      className="hl-card"
      href={propHref(r, burgundyPreview)}
      data-line="projected"
    >
      <span className="hl-who">
        <Face id={r.player.athlete_id} name={r.trend.player} />
        <span>
          <b>{r.trend.player}</b>
          <small>{opponentLine(r)}</small>
        </span>
      </span>
      <span className="hl-line">
        <b>{r.trend.line}</b>
        <span>{SHORT[r.trend.market]}</span>
      </span>
      <span className="hl-foot">
        <span>
          FanDuel
          {s.price != null ? ` ${odds(s.price)}` : ""}
        </span>
        {s.projection != null && (
          <span className="hl-badge">
            VQ Projection: {s.projection} {SHORT[r.trend.market]}
            {s.hits != null && s.n
              ? ` · ${s.hits}/${s.n} ${s.over ? "over" : "under"}`
              : ""}
          </span>
        )}
      </span>
    </Link>
  );
}

/** A last recorded line with no current projection, labelled as such. */
function SnapshotCard({
  row,
  observed,
  burgundyPreview,
}: {
  row: PropRow;
  observed: number;
  burgundyPreview: boolean;
}) {
  return (
    <Link
      className="hl-card hl-recorded"
      href={propHref(row, burgundyPreview)}
      data-line="recorded"
    >
      <span className="hl-who">
        <Face id={row.player.athlete_id} name={row.trend.player} />
        <span>
          <b>{row.trend.player}</b>
          <small>{opponentLine(row)}</small>
        </span>
      </span>
      <span className="hl-line">
        <b>{row.trend.line}</b>
        <span>{SHORT[row.trend.market]}</span>
      </span>
      <span className="hl-foot">
        <span className="hl-badge hl-muted">
          Last recorded · FanDuel {lineSeen(observed)} · no projection yet
        </span>
      </span>
    </Link>
  );
}

/** NHL anytime goal prices as compact cards, with VQ's goal projection where it exists. */
function NhlLineCards() {
  const { member, rows, failed, now } = useNhlScorerBoard();
  const cards = member ? scorerCards(rows, now, failed, 6) : [];
  const { projections } = useNhlProjection(cards.length > 0);
  return (
    <>
      {cards.map(({ read: r, currentUntil }) => {
        const proj = projectionFor(projections, r.game_id, r.player);
        const opponent =
          r.team_abbr === r.home
            ? `vs ${r.away}`
            : r.team_abbr === r.away
              ? `@ ${r.home}`
              : `${r.away} @ ${r.home}`;
        return (
          <Link
            key={`${r.game_id}:${r.player}`}
            className={`hl-card${currentUntil === null ? " hl-recorded" : ""}`}
            href="/nhl?tab=scorers"
            data-line={currentUntil === null ? "recorded" : "nhl"}
          >
            <span className="hl-who">
              <NhlFace name={r.player} team={r.team_abbr} />
              <span>
                <b>{r.player}</b>
                <small>
                  {r.team_abbr ? `${r.team_abbr} ${opponent}` : opponent} ·{" "}
                  {gameWhen(r.start_time, now)}
                </small>
              </span>
            </span>
            <span className="hl-line">
              <b>{odds(r.odds)}</b>
              <span>Anytime goal</span>
            </span>
            <span className="hl-foot">
              {currentUntil === null ? (
                <span className="hl-badge hl-muted">
                  Last recorded · FanDuel {etClock(r.observed_at)} ET
                </span>
              ) : (
                <>
                  <span>FanDuel</span>
                  {proj ? (
                    <span className="hl-badge">
                      VQ projection {Math.round(proj.goal * 100)}% ·{" "}
                      {proj.shots.toFixed(1)} shots
                    </span>
                  ) : (
                    <span className="hl-badge hl-muted">
                      {r.implied}% implied · no projection yet
                    </span>
                  )}
                </>
              )}
            </span>
          </Link>
        );
      })}
    </>
  );
}

/** A streak as a rail card (desktop) or a one-line row (phones). */
function StreakItem({
  r,
  burgundyPreview,
  variant,
}: {
  r: PropRow;
  burgundyPreview: boolean;
  variant: "card" | "row";
}) {
  const over = r.streak > 0;
  const label = `${Math.abs(r.streak)} straight ${over ? "overs" : "unders"}`;
  if (variant === "row")
    return (
      <Link
        className={`hl-streak-row ${over ? "over" : "under"}`}
        href={propHref(r, burgundyPreview)}
      >
        <Flame size={16} aria-hidden="true" />
        <span>
          <b>{r.trend.player}</b> · {label} · {SHORT[r.trend.market]}{" "}
          {r.trend.line}
        </span>
      </Link>
    );
  return (
    <Link
      className="hl-card hl-streak-card"
      href={propHref(r, burgundyPreview)}
      data-line="streak"
    >
      <span className="hl-who">
        <Face id={r.player.athlete_id} name={r.trend.player} />
        <span>
          <b>{r.trend.player}</b>
          <small>
            {opponentLine(r)} · {SHORT[r.trend.market]} {r.trend.line}
          </small>
        </span>
      </span>
      <span className={`hl-flame ${over ? "over" : "under"}`}>
        <Flame size={13} aria-hidden="true" /> {label}
      </span>
    </Link>
  );
}

/**
 * Top player lines: NBA projections against the line, NHL anytime goal prices and, on desktop,
 * active streaks, in one swipe rail. Missing projections fall back to labelled last recorded lines.
 */
function PlayerLines({
  edges,
  now,
  burgundyPreview,
}: {
  edges: Edges;
  now: number;
  burgundyPreview: boolean;
}) {
  const top = useMemo(
    () => (edges.member ? topGaps(edges.rows, now, 6) : []),
    [edges.member, edges.rows, now],
  );
  const snapshots = useMemo(() => {
    if (!edges.member || top.length >= 3) return [];
    const seen = new Set(top.map((row) => String(row.player.athlete_id)));
    return playerLineSnapshots(
      edges.rows.filter((row) => !seen.has(String(row.player.athlete_id))),
      now,
      4 - top.length,
    );
  }, [edges.member, edges.rows, now, top]);
  const hot = useMemo(
    () => (edges.member ? hotStreaks(edges.rows, now, 4) : []),
    [edges.member, edges.rows, now],
  );
  const bookCount = edges.member ? edges.rows.length : 0;
  return (
    <section className="hl-section" aria-labelledby="hl-lines-title">
      <div className="hl-head">
        <h2 id="hl-lines-title">
          <Sparkles size={14} aria-hidden="true" /> Top player lines
          <span> · Projections</span>
        </h2>
        <Link
          href="/parlays"
          title={bookCount ? `${bookCount} book lines` : undefined}
        >
          All Player Props <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
      </div>
      {edges.state === "loading" && (
        <div className="hl-rail g-rail" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="hl-card h3-skeleton" />
          ))}
        </div>
      )}
      {edges.state === "error" && (
        <>
          <p className="h3-quiet">
            Player lines didn&rsquo;t load.{" "}
            <Link href="/parlays">Open Prop Finder</Link>
          </p>
          {/* NHL prices load on their own read and membership check, so an NBA failure
              doesn't hide them. */}
          <div className="hl-rail g-rail" aria-label="NHL player lines">
            <NhlChipHold>
              <NhlLineCards />
            </NhlChipHold>
          </div>
        </>
      )}
      {edges.state === "ready" && !edges.member && (
        <Link className="h3-locked" href="/membership">
          <Lock size={18} />
          <span>
            <b>Tonight&rsquo;s player lines are for members</b>
            <small>
              VQ&rsquo;s projection against every line, the best price across
              books and every hit rate.
            </small>
          </span>
          <ArrowUpRight size={16} />
        </Link>
      )}
      {edges.state === "ready" && edges.member && (
        <div className="hl-rail g-rail" aria-label="Player lines">
          {top.slice(0, 1).map((r) => (
            <LineCard key={r.key} r={r} burgundyPreview={burgundyPreview} />
          ))}
          <NhlChipHold>
            <NhlLineCards />
          </NhlChipHold>
          {top.slice(1).map((r) => (
            <LineCard key={r.key} r={r} burgundyPreview={burgundyPreview} />
          ))}
          {snapshots.map(({ row, observed }) => (
            <SnapshotCard
              key={row.key}
              row={row}
              observed={observed}
              burgundyPreview={burgundyPreview}
            />
          ))}
          {hot.map((r) => (
            <StreakItem
              key={`streak:${r.key}`}
              r={r}
              burgundyPreview={burgundyPreview}
              variant="card"
            />
          ))}
        </div>
      )}
      {edges.state === "ready" &&
        edges.member &&
        !top.length &&
        !snapshots.length && (
          <p className="h3-quiet">
            No NBA projections are posted yet tonight.{" "}
            <Link href="/parlays">See every prop</Link>
          </p>
        )}
    </section>
  );
}

/** Active streaks as one-line rows: phones only, since desktop shows them in the lines rail. */
function StreakList({
  edges,
  now,
  burgundyPreview,
}: {
  edges: Edges;
  now: number;
  burgundyPreview: boolean;
}) {
  const hot = useMemo(
    () => (edges.member ? hotStreaks(edges.rows, now, 1) : []),
    [edges.member, edges.rows, now],
  );
  if (!hot.length) return null;
  return (
    <section
      className="hl-section hl-streaks"
      aria-labelledby="hl-streaks-title"
    >
      <div className="hl-head">
        <h2 id="hl-streaks-title">
          <Flame size={14} aria-hidden="true" /> Active streaks
        </h2>
      </div>
      <div className="hl-streak-list">
        {hot.map((r) => (
          <StreakItem
            key={r.key}
            r={r}
            burgundyPreview={burgundyPreview}
            variant="row"
          />
        ))}
      </div>
    </section>
  );
}

export type Home3ViewProps = {
  prices?: Map<string, Price>;
  now: number;
  dayLabel: string;
  name: string;
  rows: BoardRow[];
  edges: Edges;
  loading: string[];
  failed: string[];
  zoneHref: string;
  dealer: ReactNode;
  burgundyPreview?: boolean;
  scoreTimes?: Partial<Record<Sport, number>>;
  /** Today's approved podcast clip; null until one is bound, and the hero is then absent. */
  clip?: PodcastClip | null;
  clips?: readonly PodcastClip[];
};

/**
 * Home, display only, top to bottom: greeting, sports, tools, live and next games, tonight's
 * headliner, props, streaks, The Dealer, and the full board. On desktop the game board sits
 * alongside the main research column; phones retain their one-column reading order.
 */
export function Home3View({
  now,
  dayLabel,
  name,
  rows,
  edges,
  loading,
  failed,
  zoneHref,
  dealer,
  burgundyPreview = false,
  scoreTimes = {},
  prices,
  clip = null,
  clips,
}: Home3ViewProps) {
  // Rails filter on the later of the page clock and when the edge rows were last rebuilt.
  const clock = Math.max(now, edges.now);
  const t = tally(rows);
  // One lead story: while approved headlines are on screen they lead, and the computed headliner
  // steps aside (audit, Dec 13). It returns as soon as the headlines are empty or fail to load.
  const [headlines, setHeadlines] = useState(false);
  const hello = (
    <header className="h3-hello">
      <h1>
        <span>{greeting(now)}</span>
        {name ? (
          <>
            {", "}
            <b>{name}</b>
          </>
        ) : (
          ""
        )}
      </h1>
      <p>
        {dayLabel} · {t.games} {t.games === 1 ? "game" : "games"} tonight
        {t.live > 0 && (
          <>
            {" · "}
            <span className="h3-live">
              <i aria-hidden="true" /> {t.live} live now
            </span>
          </>
        )}
      </p>
    </header>
  );
  const dealerSection = (
    <section className="h3-section h3-dealer" aria-labelledby="h3-dealer-title">
      <SectionHead
        id="h3-dealer-title"
        eyebrow="Published research"
        title={
          <>
            <span>From</span> The Dealer
          </>
        }
        link={{ href: zoneHref, label: "The Zone" }}
      />
      <BelowFold>{dealer}</BelowFold>
    </section>
  );
  if (burgundyPreview)
    // Podcast-first Home (Mike/Elo, Dec 28): the shell header, today's approved clip, then
    // Tonight's Board. No greeting, sport/Fear pill row or headline carousel above the board; those
    // components stay in the code and return by putting them back here. Mike, Dec 28: Home is only
    // the clip and Tonight's Board; player lines, streaks, The Dealer and goal prices live on the
    // sport desks.
    return (
      <div className="h3-layout hp-layout">
        <div className="home3 hr hp">
          <NewsTicker />
          <PodcastHero clip={clip} clips={clips} />
          <div className="hr-board">
            <LiveFeedPill readAt={Object.values(scoreTimes).length ? Math.max(...Object.values(scoreTimes)) : null} />
            <QuantumDesks rows={rows} />
            <Board
              member={edges.member}
              prices={prices}
              rows={rows}
              loading={loading}
              failed={failed}
              podcastFirst={{ dayLabel, member: edges.member }}
            />
          </div>
          <footer className="h3-foot">Research, not guarantees. Prices can change · 21+</footer>
        </div>
      </div>
    );
  return (
    <div className="h3-layout">
      <div className="home3">
        {hello}
        {/* Approved headlines lead Home, above the sports and tools (Mike, Dec 12). */}
        <HeadlineHero onShown={setHeadlines} />
        <SportChips />
        <ToolRail />
        <Ticker rows={rows} />
        <div className="h3-workspace">
          <div className="h3-workspace-main">
            {headlines ? null : (
              <Headliner
                edges={edges}
                rows={rows}
                now={clock}
                zoneHref={zoneHref}
                burgundyPreview={burgundyPreview}
                scoreTimes={scoreTimes}
              />
            )}
            <EdgeRail
              edges={edges}
              now={clock}
              burgundyPreview={burgundyPreview}
            />
            <BelowFold>
              <NhlChipHold>
                <NhlScorerSection />
              </NhlChipHold>
              <SoccerSection />
            </BelowFold>
            <StreakRail
              rows={edges.rows}
              now={clock}
              burgundyPreview={burgundyPreview}
            />
            {dealerSection}
          </div>
          <div className="h3-workspace-board">
            <Board member={edges.member} rows={rows} loading={loading} failed={failed} />
          </div>
        </div>
        {burgundyPreview && <Ticker rows={rows} />}
        <footer className="h3-foot">
          Research, not guarantees. Projections come from each player&rsquo;s
          game log on fresh lines only; they are not win chances or edges.
        </footer>
      </div>
    </div>
  );
}

/** The arena Home with its reads: schedules, live scores, tonight's props and The Dealer. */
export default function Home3({
  schedule: streamed,
  nflGames,
  nflUnavailable,
  zoneHref = "/community",
  burgundyPreview = false,
  clip = null,
  clips,
}: Home3Props) {
  // The owner preview also accepts an already-read schedule.
  const schedule = useMemo(
    () =>
      streamed !== undefined
        ? streamed
        : Promise.resolve({
            games: nflGames,
            unavailable: Boolean(nflUnavailable),
          }),
    [streamed, nflGames, nflUnavailable],
  );
  const nfl = useNflGames(schedule);
  const {
    now,
    day,
    rows: allTonight,
    loads,
  } = useTonightSchedules(nfl.games, nfl.failed, true, burgundyPreview);
  // Mike, Dec 29: a college game against a non-Division I school (sportsbooks don't list them)
  // stays on the NCAAB desk but is left off Tonight's Board.
  const tonight = useMemo(
    () => allTonight.filter((g) => g.sport !== "ncaab" || divisionOneMatchup(g.awayId, g.homeId)),
    [allTonight],
  );
  const { live, retrievedAt } = useLiveScores();
  const edges = useEdges();
  const name = useName();
  const facesByGame = useBoardPrices(
    tonight,
    !!burgundyPreview && edges.member,
  );
  // Only a paired FanDuel snapshot qualifies. Mike, Dec 29: the latest price holds until tip-off and
  // changes when the line moves; it never blanks out because a refresh is late.
  const prices = useMemo(() => {
    if (!edges.member) return new Map<string, Price>();
    const result = new Map(facesByGame);
    for (const sport of ["nhl", "ncaab"] as const) {
      const load = loads[sport];
      if (load.state !== "ok" || !load.moneylines) continue;
      const { faces, quoteTimes } = homeMoneylines(
        load.moneylines,
        Math.max(edges.now, Date.now()),
        new Map(load.games.map(g => [g.id, { away: g.awayName || g.away, home: g.homeName || g.home }])),
      );
      const starts = new Map(load.games.map((g) => [g.id, Date.parse(g.start)]));
      for (const [id, face] of Object.entries(faces)) {
        if (quoteTimes[id] && Number.isFinite(starts.get(id)))
          result.set(`${sport}:${id}`, {
            ...face.away,
            observed: Date.parse(quoteTimes[id].observedAt),
            expiresAt: starts.get(id)!,
          });
      }
    }
    return result;
  }, [loads, edges.member, edges.now, facesByGame]);
  const rows = useMemo(() => board(tonight, live, { now: Date.now(), retrievedAt }), [tonight, live, retrievedAt, edges.now]);
  const clientSports = ["nba", "nhl", "ncaab"] as const;
  return (
    <Home3View
      now={now}
      prices={prices}
      dayLabel={day.label}
      name={name}
      burgundyPreview={burgundyPreview}
      clip={clip}
      clips={clips}
      scoreTimes={retrievedAt}
      rows={rows}
      edges={edges}
      zoneHref={zoneHref}
      loading={[
        ...(nfl.loading ? ["NFL"] : []),
        ...clientSports
          .filter((s) => loads[s].state === "loading")
          .map((s) => SPORTS[s].label),
      ]}
      failed={[
        ...(nfl.failed ? ["NFL"] : []),
        ...clientSports
          .filter((s) => loads[s].state === "error")
          .map((s) => SPORTS[s].label),
      ]}
      dealer={
        <SectionBoundary name="Dealer publications">
          <HomeDealer sport="all" zoneHref={zoneHref} variant="tiles" />
        </SectionBoundary>
      }
    />
  );
}

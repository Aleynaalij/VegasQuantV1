"use client";
/**
 * The game hub (Mike, 2026-12-01: "let's get rid of going 30 places for one game"). Every game
 * page, every sport, is one place with the same tabs: Live (score, period scores, team stats, box
 * score, latest plays), Halftime reads (NBA and NFL: what each player needs and the live line worth
 * taking, with a shareable card), then the page's own research, lines and Zone posts.
 *
 * The page keeps its header; the hub is one page with every section visible and a sticky bar that
 * jumps between them (and highlights the one on screen). Links can land on a section: #game-<id>.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { LiveSport } from "@/lib/live-scores";
import type { LiveSummary } from "@/lib/live-game";
import LiveBoard from "./live-board";
import HalftimeReads from "./halftime-reads";
import WatchReplay from "./watch-replay";
import "@/app/game-hub.css";

export type HubGame = {
  /** Our id for the game (nba_games / games / sports_games). */
  id: string;
  /** ESPN's id, when the slate stores it. */
  providerId?: string | null;
  away: string;
  home: string;
  start: string;
};

export type HubTab = { id: string; label: string; content: ReactNode };

const POLL_LIVE_MS = 20000;
const POLL_IDLE_MS = 120000;

function summaryUrl(sport: LiveSport, g: HubGame) {
  const q = new URLSearchParams({ sport });
  if (g.providerId && /^\d{1,15}$/.test(g.providerId)) q.set("id", g.providerId);
  else {
    q.set("away", g.away);
    q.set("home", g.home);
    q.set("start", g.start);
  }
  return `/api/live/game?${q}`;
}

/** Polls the live summary: every 20 seconds in play, every 2 minutes otherwise, paused when hidden. */
export function useLiveSummary(sport: LiveSport, game: HubGame) {
  const [summary, setSummary] = useState<LiveSummary | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const url = summaryUrl(sport, game);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (document.visibilityState === "hidden") {
        timer = setTimeout(tick, POLL_IDLE_MS);
        return;
      }
      let next: LiveSummary | null = null;
      try {
        const r = await fetch(url, { cache: "no-store" });
        const body = (await r.json()) as { summary?: LiveSummary | null };
        next = r.ok ? body.summary ?? null : null;
        if (!live) return;
        if (r.ok) {
          setSummary(next);
          setStatus("ready");
        } else setStatus((s) => (s === "ready" ? s : "unavailable"));
      } catch {
        if (live) setStatus((s) => (s === "ready" ? s : "unavailable"));
      }
      if (live) timer = setTimeout(tick, next?.state === "in" ? POLL_LIVE_MS : POLL_IDLE_MS);
    };
    tick();
    const wake = () => {
      if (document.visibilityState === "visible") {
        clearTimeout(timer);
        tick();
      }
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [url]);
  return { summary, status };
}

const READ_SPORTS = new Set<LiveSport>(["nba", "nfl"]);

export default function GameHub({
  sport,
  game,
  tabs,
  members,
}: {
  sport: LiveSport;
  game: HubGame;
  /** The page's own sections, in order (research, lines, Zone…). */
  tabs: HubTab[];
  /** Whether the viewer has research access (halftime reads use member-only lines). */
  members: boolean;
}) {
  const { summary, status } = useLiveSummary(sport, game);
  const reads = READ_SPORTS.has(sport);
  const started = summary?.state === "in" || summary?.state === "post";
  const all = useMemo(() => {
    const list: HubTab[] = [];
    // Live and reads appear once the game starts; before that the page is its own sections.
    if (started)
      list.push({
        id: "live",
        label: summary?.state === "post" ? "Box score" : "Live",
        content: <LiveBoard sport={sport} summary={summary} status={status} />,
      });
    if (reads && summary?.state === "in")
      list.push({
        id: "reads",
        label: summary?.halftime ? "Halftime reads" : "Live reads",
        content: <HalftimeReads sport={sport as "nba" | "nfl"} game={game} summary={summary} members={members} />,
      });
    return [...list, ...tabs];
  }, [sport, summary, status, reads, started, game, members, tabs]);

  // The bar highlights the section on screen; a link (#game-<id>) jumps to one.
  const [active, setActive] = useState<string | null>(null);
  const ids = all.map((t) => t.id).join("|");
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const seen = new Map<string, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id.replace(/^game-/, ""), e.isIntersecting ? e.boundingClientRect.top : Infinity);
        const top = [...seen.entries()].filter(([, y]) => y !== Infinity).sort((a, b) => a[1] - b[1])[0];
        if (top) setActive(top[0]);
      },
      { rootMargin: "-140px 0px -55% 0px" },
    );
    for (const id of ids.split("|")) {
      const el = document.getElementById(`game-${id}`);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [ids]);
  const jump = useCallback((id: string) => {
    document.getElementById(`game-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.history.replaceState(null, "", `#game-${id}`);
    setActive(id);
  }, []);
  // A link that arrives with #game-<id> lands on that section once it exists.
  useEffect(() => {
    const m = window.location.hash.match(/^#game-([a-z]+)$/);
    if (m && all.some((t) => t.id === m[1])) document.getElementById(`game-${m[1]}`)?.scrollIntoView({ block: "start" });
    // Only when the set of sections changes (e.g. Live appears at the start).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  return (
    <section className="gh" aria-label="Game hub">
      <div className="gh-bar">
        {started || status === "loading" ? (
          <div className="gh-score" aria-live="polite">
            {summary ? (
              <>
                <span>
                  {summary.away.abbreviation} <b>{summary.away.score ?? "–"}</b>
                </span>
                <span>
                  {summary.home.abbreviation} <b>{summary.home.score ?? "–"}</b>
                </span>
                <em className={summary.state === "in" ? "gh-live" : undefined}>{summary.detail}</em>
              </>
            ) : (
              <em>Checking the live feed…</em>
            )}
          </div>
        ) : null}
        <WatchReplay
          sport={sport}
          gameId={game.id}
          game={{ away: game.away, home: game.home, start: game.start, providerId: game.providerId }}
          state={summary?.state}
        />
        <nav className="gh-tabs" aria-label="Game sections">
          {all.map((t) => (
            <a
              key={t.id}
              href={`#game-${t.id}`}
              aria-current={t.id === active ? "location" : undefined}
              className={t.id === active ? "on" : undefined}
              onClick={(e) => {
                e.preventDefault();
                jump(t.id);
              }}
            >
              {t.label}
            </a>
          ))}
        </nav>
      </div>
      {all.map((t) => (
        <section key={t.id} id={`game-${t.id}`} aria-label={t.label} className="gh-panel">
          {t.content}
        </section>
      ))}
    </section>
  );
}

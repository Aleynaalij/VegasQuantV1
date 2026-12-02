"use client";
/**
 * The game hub (Mike, 2026-12-01: "let's get rid of going 30 places for one game"). Every game
 * page, every sport, is one place with the same tabs: Live (score, period scores, team stats, box
 * score, latest plays), Halftime reads (NBA and NFL: what each player needs and the live line worth
 * taking, with a shareable card), then the page's own research, lines and Zone posts.
 *
 * The page keeps its header; the hub owns the tabs. The tab is in the URL (?tab=) so a link can open
 * a game straight to its box score or its reads.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { LiveSport } from "@/lib/live-scores";
import type { LiveSummary } from "@/lib/live-game";
import LiveBoard from "./live-board";
import HalftimeReads from "./halftime-reads";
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
  const all = useMemo(() => {
    const live: HubTab = {
      id: "live",
      label: summary?.state === "post" ? "Box score" : "Live",
      content: <LiveBoard sport={sport} summary={summary} status={status} />,
    };
    const list = [live];
    // Reads are for games in progress (and before, to say when they open); a final has none.
    if (reads && summary?.state !== "post")
      list.push({
        id: "reads",
        label: summary?.halftime ? "Halftime reads" : "Live reads",
        content: <HalftimeReads sport={sport as "nba" | "nfl"} game={game} summary={summary} members={members} />,
      });
    return [...list, ...tabs];
  }, [sport, summary, status, reads, game, members, tabs]);

  const fallback = summary?.state === "pre" || (!summary && status !== "ready") ? tabs[0]?.id || "live" : "live";
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t) setChosen(t);
  }, []);
  const active = all.some((t) => t.id === chosen) ? chosen! : fallback;
  const choose = useCallback((id: string) => {
    setChosen(id);
    const u = new URL(window.location.href);
    u.searchParams.set("tab", id);
    window.history.replaceState(null, "", u);
  }, []);

  return (
    <section className="gh" aria-label="Game hub">
      <div className="gh-bar">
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
            <em>{status === "loading" ? "Checking the live feed…" : "Live feed unavailable"}</em>
          )}
        </div>
        <nav className="gh-tabs" role="tablist" aria-label="Game sections">
          {all.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`gh-tab-${t.id}`}
              aria-selected={t.id === active}
              aria-controls={`gh-panel-${t.id}`}
              className={t.id === active ? "on" : undefined}
              onClick={() => choose(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </div>
      {all.map((t) => (
        <div
          key={t.id}
          id={`gh-panel-${t.id}`}
          role="tabpanel"
          aria-labelledby={`gh-tab-${t.id}`}
          hidden={t.id !== active}
          className="gh-panel"
        >
          {t.content}
        </div>
      ))}
    </section>
  );
}

"use client";
import SectionBoundary from "@/components/section-boundary";
/**
 * The game hub (Mike, 2026-12-01: "let's get rid of going 30 places for one game"). Every game
 * page, every sport, is one place with the same tabs: Live (score, period scores, team stats, box
 * score, latest plays), Halftime reads (NBA and NFL: what each player needs and the live line worth
 * taking, with a shareable card), then the page's own research, lines and Zone posts.
 *
 * The page keeps its header; the hub is one page with every section visible and a sticky bar that
 * jumps between them (and highlights the one on screen). Links can land on a section: #game-<id>.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { LiveSport } from "@/lib/live-scores";
import type { LiveSummary } from "@/lib/live-game";
import {
  applyHubResponse,
  initialHub,
  liveActionsAllowed,
  LIVE_ACTION_MAX_AGE_MS,
} from "@/lib/live-hub-state";
import dynamic from "next/dynamic";
import LiveBoard from "./live-board";
import HalftimeReads from "./halftime-reads";
import { MatchupScoreboard } from "./matchup-scoreboard";
import "@/app/game-hub.css";

const NflIncentives = dynamic(
  () => import("@/components/contract-intel/nfl-incentives"),
);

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
  if (g.providerId && /^\d{1,15}$/.test(g.providerId))
    q.set("id", g.providerId);
  else {
    q.set("away", g.away);
    q.set("home", g.home);
    q.set("start", g.start);
  }
  return `/api/live/game?${q}`;
}

/** Polls the live summary: every 20 seconds in play, every 2 minutes otherwise, paused when hidden. */
export function useLiveSummary(sport: LiveSport, game: HubGame) {
  const url = summaryUrl(sport, game);
  const key = sport + ":" + game.id + ":" + url;
  const providerId =
    game.providerId && /^\d{1,15}$/.test(game.providerId)
      ? game.providerId
      : null;
  const [snapshot, setSnapshot] = useState(() => initialHub(key));
  useEffect(() => {
    let active = true;
    let polling = false;
    let last = initialHub(key);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    const publish = (next: typeof last) => {
      if (!active) return;
      last = next;
      setSnapshot(next);
      clearTimeout(expiry);
      if (liveActionsAllowed(next, Date.now())) {
        const at = Date.parse(next.summary!.sourceReceivedAt!);
        expiry = setTimeout(
          () => publish({ ...last, status: "unavailable" }),
          Math.max(0, at + LIVE_ACTION_MAX_AGE_MS - Date.now()),
        );
      }
    };
    publish(last);
    const tick = async () => {
      if (polling || !active) return;
      if (document.visibilityState === "hidden") {
        timer = setTimeout(tick, POLL_IDLE_MS);
        return;
      }
      polling = true;
      controller = new AbortController();
      const deadline = setTimeout(() => controller?.abort(), 12000);
      try {
        const r = await fetch(url, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = (await r.json()) as { summary?: LiveSummary | null };
        if (active)
          publish(
            applyHubResponse(
              last,
              key,
              sport,
              providerId,
              { ok: r.ok, summary: body.summary },
              Date.now(),
            ),
          );
      } catch {
        if (active)
          publish(
            applyHubResponse(
              last,
              key,
              sport,
              providerId,
              { ok: false },
              Date.now(),
            ),
          );
      } finally {
        clearTimeout(deadline);
        polling = false;
        if (active)
          timer = setTimeout(
            tick,
            last.summary?.state === "in" ? POLL_LIVE_MS : POLL_IDLE_MS,
          );
      }
    };
    tick();
    const wake = () => {
      if (document.visibilityState === "visible") {
        clearTimeout(timer);
        if (
          last.summary?.state === "in" &&
          !liveActionsAllowed(last, Date.now())
        )
          publish({ ...last, status: "unavailable" });
        tick();
      } else if (last.summary?.state === "in")
        publish({ ...last, status: "unavailable" });
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
      active = false;
      controller?.abort();
      clearTimeout(timer);
      clearTimeout(expiry);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [key, url, sport, providerId]);
  // The old game must never render for one frame after a route/key change.
  const current = snapshot.key === key ? snapshot : initialHub(key);
  const actionsAllowed = liveActionsAllowed(current, Date.now());
  return {
    summary: current.summary,
    status:
      current.summary?.state === "in" && !actionsAllowed
        ? ("unavailable" as const)
        : current.status,
    actionsAllowed,
  };
}

const READ_SPORTS = new Set<LiveSport>(["nba", "nfl"]);

export default function GameHub({
  sport,
  game,
  tabs,
  members,
  matchupIntro,
  onSummary,
}: {
  sport: LiveSport;
  game: HubGame;
  /** The page's own sections, in order (research, lines, Zone…). */
  tabs: HubTab[];
  /** Whether the viewer has research access (halftime reads use member-only lines). */
  members: boolean;
  matchupIntro?: (live: boolean) => ReactNode;
  /** The live summary, for a page header that shows the score: one score per room. */
  /** The hub's live summary, and whether the feed is failing (the summary is then the last one it had). */
  onSummary?: (summary: LiveSummary | null, delayed: boolean) => void;
}) {
  const { summary, status, actionsAllowed } = useLiveSummary(sport, game);
  const delayed = status === "unavailable";
  useEffect(() => onSummary?.(summary, delayed), [summary, delayed, onSummary]);
  const liveFirst = !!matchupIntro && summary?.state === "in";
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
        content: actionsAllowed ? (
          <HalftimeReads
            key={game.id}
            sport={sport as "nba" | "nfl"}
            game={game}
            summary={summary}
            members={members}
          />
        ) : (
          <p className="gh-note" role="status">
            Live data delayed. Reads and card export resume after a fresh
            exact-game response.
          </p>
        ),
      });
    return [...list, ...tabs];
  }, [
    sport,
    summary,
    status,
    reads,
    started,
    game,
    members,
    tabs,
    actionsAllowed,
  ]);

  // The bar highlights the section on screen; a link (#game-<id>) jumps to one.
  const [active, setActive] = useState<string | null>(null);
  const ids = all.map((t) => t.id).join("|");
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const seen = new Map<string, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          seen.set(
            e.target.id.replace(/^game-/, ""),
            e.isIntersecting ? e.boundingClientRect.top : Infinity,
          );
        const top = [...seen.entries()]
          .filter(([, y]) => y !== Infinity)
          .sort((a, b) => a[1] - b[1])[0];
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
    document
      .getElementById(`game-${id}`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.history.replaceState(null, "", `#game-${id}`);
    setActive(id);
  }, []);
  // A link that arrives with #game-<id> lands on that section once it exists.
  useEffect(() => {
    const m = window.location.hash.match(/^#game-([a-z]+)$/);
    if (m && all.some((t) => t.id === m[1]))
      document
        .getElementById(`game-${m[1]}`)
        ?.scrollIntoView({ block: "start" });
    // Only when the set of sections changes (e.g. Live appears at the start).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  return (
    <section className="gh" aria-label="Game hub">
      {!liveFirst && status !== "loading" && matchupIntro?.(false)}
      {started && !liveFirst && summary ? (
        <SectionBoundary name="The scoreboard">
          <MatchupScoreboard
            summary={summary}
            delayed={status === "unavailable"}
            fallbackNames={game}
          />
        </SectionBoundary>
      ) : null}
      {liveFirst && summary && (
        <header className="gh-matchup-live">
          <h1 className="sr-only">
            {game.away} at {game.home}
          </h1>
          <div className="gh-matchup-status">
            <span>
              {status === "unavailable"
                ? "Feed delayed"
                : summary.halftime
                  ? "Halftime"
                  : "Live"}
            </span>
            <span>{summary.halftime ? null : summary.detail}</span>
          </div>
          <div className="gh-matchup-teams">
            {[summary.away, summary.home].map((team) => (
              <div key={team.abbreviation}>
                <span>{team.name || team.abbreviation}</span>
                <strong>{team.score ?? "–"}</strong>
              </div>
            ))}
          </div>
          {status === "unavailable" && (
            <p className="gh-room-play-clock">
              Showing the last available update.
            </p>
          )}
          {summary.plays[0] ? (
            <div className="gh-matchup-play">
              <small>
                {summary.plays[0].scoring
                  ? "Latest play · Scoring play"
                  : "Latest play"}
              </small>
              <p>{summary.plays[0].text}</p>
              {summary.plays[0].clock && (
                <span className="gh-room-play-clock">
                  Game clock: {summary.plays[0].clock}
                </span>
              )}
            </div>
          ) : (
            <p className="gh-room-play-clock">
              Play-by-play is not available yet.
            </p>
          )}
        </header>
      )}
      <div className="gh-bar">
        {started ||
        status === "loading" ||
        (matchupIntro && status === "unavailable") ? (
          <div className="gh-score" aria-live="polite">
            {summary ? (
              <>
                <span>
                  {summary.away.abbreviation} <b>{summary.away.score ?? "–"}</b>
                </span>
                <span>
                  {summary.home.abbreviation} <b>{summary.home.score ?? "–"}</b>
                </span>
                <em
                  className={
                    summary.state === "in" && status !== "unavailable"
                      ? "gh-live"
                      : undefined
                  }
                >
                  {status === "unavailable"
                    ? summary.state === "post"
                      ? "Final · stats delayed"
                      : "Feed delayed"
                    : summary.detail}
                </em>
              </>
            ) : (
              <em>
                {status === "unavailable"
                  ? "Live feed unavailable. Retrying…"
                  : "Checking the live feed…"}
              </em>
            )}
          </div>
        ) : null}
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
      {sport === "nfl" && members && (
        <SectionBoundary name="Game incentives">
          <NflIncentives
            room={game}
            box={summary?.nflCredits}
            delayed={delayed}
          />
        </SectionBoundary>
      )}
      {all.map((t) => (
        <section
          key={t.id}
          id={`game-${t.id}`}
          aria-label={t.label}
          className="gh-panel"
        >
          {liveFirst && t.id === "research" && matchupIntro?.(true)}
          <SectionBoundary name={t.label}>{t.content}</SectionBoundary>
        </section>
      ))}
    </section>
  );
}

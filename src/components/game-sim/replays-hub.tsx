"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { PlayCircle } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useReplayAccess } from "@/lib/use-replay-access";
import { NBA_COLORS, NFL_COLORS, matchKits } from "@/lib/team-colors";
import type { ReplayGame } from "@/lib/game-sim/replay-index";

/**
 * Game Replays (REPLAY-004), for members: recent finished NFL and NBA games, each one tap from its
 * play-by-play replay. The list comes from the same public files the replays play from, so every
 * game listed can be replayed. Not the Simulator: these are real, finished games.
 */
type Sport = "nfl" | "nba";
type Source = { provider: string; license: string; url: string; retrieved_at: string };
type Found =
  | { status: "ready"; games: ReplayGame[]; source: Source }
  | { status: "missing"; reasons: string[] };

const LABEL: Record<Sport, string> = { nfl: "NFL", nba: "NBA" };

export default function ReplaysHub({ initial }: { initial: Sport }) {
  const access = useReplayAccess();
  const [sport, setSport] = useState<Sport>(initial);
  if (access === null) return <p role="status">Checking access…</p>;
  if (!access)
    return (
      <section className="replays">
        <Heading />
        <p className="notice">
          Game replays are for members. <Link href="/membership">See membership</Link>
        </p>
      </section>
    );
  return (
    <section className="replays" aria-label="Game replays">
      <Heading />
      <div className="replays-tabs" role="tablist" aria-label="Sport">
        {(["nfl", "nba"] as Sport[]).map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={sport === s}
            className={sport === s ? "on" : ""}
            onClick={() => {
              setSport(s);
              try {
                window.history.replaceState(null, "", `/replays?sport=${s}`);
              } catch {}
            }}
          >
            {LABEL[s]}
          </button>
        ))}
      </div>
      <GameList key={sport} sport={sport} />
    </section>
  );
}

function Heading() {
  return (
    <div className="heading">
      <div>
        <span className="eyebrow">MEMBERS</span>
        <h1>Game replays</h1>
        <p>Watch a finished game again, play by play, from its recorded play-by-play.</p>
      </div>
    </div>
  );
}

function GameList({ sport }: { sport: Sport }) {
  const [found, setFound] = useState<Found | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    const done = (f: Found) => live && setFound(f);
    setFound(null);
    (async () => {
      try {
        const token = (await supabase.auth.getSession()).data.session?.access_token;
        if (!token) return done({ status: "missing", reasons: ["Sign in again to see replays."] });
        const res = await fetch(`/api/simulator/replays?sport=${sport}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const body = await res.json().catch(() => null);
        if (!res.ok || !body)
          return done({
            status: "missing",
            reasons: [body?.error ?? body?.reasons?.[0] ?? "Replays couldn’t be loaded. Try again shortly."],
          });
        if (body.status === "ready" && Array.isArray(body.games)) return done(body as Found);
        done({ status: "missing", reasons: body.reasons ?? ["Replays couldn’t be loaded."] });
      } catch {
        done({ status: "missing", reasons: ["Replays couldn’t be loaded. Check your connection and try again."] });
      }
    })();
    return () => {
      live = false;
    };
  }, [sport, retry]);

  const days = useMemo(() => {
    if (found?.status !== "ready") return [];
    const by = new Map<string, ReplayGame[]>();
    for (const g of found.games) by.set(g.date, [...(by.get(g.date) ?? []), g]);
    return [...by.entries()];
  }, [found]);

  if (!found)
    return (
      <p role="status" className="replays-loading">
        Loading finished {LABEL[sport]} games…
      </p>
    );
  if (found.status === "missing")
    return (
      <div className="notice" role="status">
        {found.reasons.map((r) => (
          <p key={r}>{r}</p>
        ))}
        <button type="button" onClick={() => setRetry((n) => n + 1)}>
          Try again
        </button>
      </div>
    );
  return (
    <>
      {days.map(([date, games]) => (
        <section key={date} className="replays-day" aria-label={dayLabel(date)}>
          <h2>{dayLabel(date)}</h2>
          <ul>
            {games.map((g) => (
              <li key={g.id}>
                <GameCard game={g} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      <footer className="replays-credit">
        <p>
          Games and scores from{" "}
          <a href={found.source.url} rel="noopener noreferrer" target="_blank">
            {found.source.provider}
          </a>{" "}
          play-by-play ({found.source.license}) · retrieved{" "}
          {new Date(found.source.retrieved_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
        </p>
        <p>
          A game appears here once its play-by-play is published,{" "}
          {sport === "nfl" ? "usually the morning after." : "usually within a day or two."} Replays of finished
          games · not picks · no predictions.
        </p>
      </footer>
    </>
  );
}

function GameCard({ game }: { game: ReplayGame }) {
  const kits = matchKits(game.sport === "nfl" ? NFL_COLORS : NBA_COLORS, game.home.abbr, game.away.abbr);
  const winner = game.away.score === game.home.score ? null : game.away.score > game.home.score ? "away" : "home";
  const row = (side: "away" | "home") => {
    const t = game[side];
    const k = kits[side];
    return (
      <span className={`replays-team${winner === side ? " won" : ""}`}>
        <i style={{ background: k.fill, color: k.text, borderColor: k.trim }} aria-hidden="true">
          {t.abbr}
        </i>
        <span className="replays-name">{t.name}</span>
        <b>{t.score}</b>
      </span>
    );
  };
  return (
    <Link
      className="replays-card"
      href={game.href}
      aria-label={`${game.away.name} ${game.away.score}, ${game.home.name} ${game.home.score}. Watch replay`}
    >
      <span className="replays-teams">
        {row("away")}
        {row("home")}
      </span>
      <span className="replays-watch">
        <PlayCircle size={18} aria-hidden="true" />
        Watch
      </span>
    </Link>
  );
}

function dayLabel(date: string) {
  // Noon UTC keeps the calendar date in every US time zone.
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { gameHubPath } from "@/lib/game-hub-path";
import { NBA_GAME_COLUMNS, type NbaGame } from "@/lib/nba-board";
import { nbaWhen } from "@/lib/nba-home";
import "./answer.css";

function final(g: NbaGame) {
  return (
    g.status === "STATUS_FINAL" &&
    [g.away_score, g.home_score].every(
      (n) => n != null && Number.isInteger(n) && n > 0,
    ) &&
    g.home_score !== g.away_score &&
    /^https:\/\/www\.espn\.com\/nba\/game\/_\/gameId\/\d+$/.test(g.source) &&
    Number.isFinite(Date.parse(g.updated_at)) &&
    Date.parse(g.tipoff) < Date.now()
  );
}

// The same public scoreboard projection as the Game Room. No session, price or post data in URLs.
export default function NbaPreview({ game }: { game?: NbaGame }) {
  const [result, set] = useState<NbaGame | null | "error">();
  const complete = game && final(game);
  useEffect(() => {
    if (complete) return;
    let active = true;
    async function read() {
      let query = supabase
        .from("nba_games")
        .select(NBA_GAME_COLUMNS)
        .eq("status", "STATUS_FINAL")
        .lt("tipoff", game?.tipoff ?? new Date().toISOString());
      if (game) query = query.eq("away_team", game.away_team);
      const { data, error } = await query
        .order("tipoff", { ascending: false })
        .limit(8);
      if (active)
        set(
          error ? "error" : ((data as NbaGame[] | null)?.find(final) ?? null),
        );
    }
    void read().catch(() => {
      if (active) set("error");
    });
    return () => {
      active = false;
    };
  }, [complete, game?.tipoff, game?.away_team]);
  const fact = complete ? game : result;
  const upcoming =
    game &&
    game.status === "STATUS_SCHEDULED" &&
    !game.tipoff_tbd &&
    Date.parse(game.tipoff) > Date.now();
  return (
    <section className="vq-answer">
      <h3>
        {complete
          ? "Final score"
          : game
            ? "Matchup preview"
            : "NBA · Recent final"}
      </h3>
      {fact === undefined ? (
        <p>Checking recorded finals…</p>
      ) : !fact || fact === "error" ? (
        <p>
          {fact === "error"
            ? "Score history could not load."
            : "No verified final available."}{" "}
          <Link href="/nba?tab=trends">Explore NBA season stats →</Link>
        </p>
      ) : (
        <>
          <p>
            {!complete && game ? "Previous road game · " : ""}
            {nbaWhen(fact.tipoff, {
              month: "short",
              day: "numeric",
              year: "numeric",
            })}{" "}
            · {fact.away_team} {fact.away_score} – {fact.home_score}{" "}
            {fact.home_team}
          </p>
          <p>
            Winning margin · {Math.abs(fact.home_score! - fact.away_score!)}{" "}
            points ·{" "}
            <a href={fact.source} target="_blank" rel="noreferrer">
              ESPN box score ↗
            </a>
            Updated{" "}
            {nbaWhen(fact.updated_at, {
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })}{" "}
            ET
          </p>
          {!complete && (
            <Link href={gameHubPath("nba", fact.slug)}>
              Open this Game Room →
            </Link>
          )}
        </>
      )}
      {upcoming ? (
        <Link
          href={"/nba?tab=props&stat=pts&game=" + encodeURIComponent(game.id)}
        >
          Check a points line · member tools →
        </Link>
      ) : (
        game && <Link href="#game-zone">View matchup posts →</Link>
      )}
    </section>
  );
}

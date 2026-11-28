"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { NbaGame } from "@/lib/nba-board";
import {
  boxRowsFromGames,
  latestInjuries,
  propTrends,
  seasonLines,
  type DefenseRow,
  type JoinedBoxRow,
  type Market,
  type PlayerLine,
  type PropTrend,
} from "@/lib/nba-research-tab";
import NbaPropCard from "./nba-prop-card";
import {
  tonightAvailability,
  type Availability,
} from "@/lib/nba-availability";
import "@/app/nba-research-tab.css";

type Loaded = {
  line: PlayerLine;
  trend: PropTrend;
  defense: DefenseRow[];
  availability: Availability | null;
};

const JOIN =
  "game_id,athlete_id,player,team,played,minutes,points,rebounds,assists,threes,position,nba_game_results!inner(nba_games!inner(tipoff,season,season_type,away_team,home_team,away_abbreviation,home_abbreviation))";

/**
 * Before tip: his minutes tonight after the teammates this game's injury report has Out or
 * Doubtful (src/lib/nba-availability.ts), from his team's confirmed games this season and phase.
 * Teammates traded away drop out there (they did not play his recent games). Null when a read
 * fails (members-only reports, a network error): the card keeps its own baseline then.
 */
async function teamAvailability(
  line: PlayerLine,
  game: Pick<NbaGame, "id" | "season" | "season_type" | "tipoff">,
): Promise<Availability | null> {
  // Paged: a full season of a team's box rows passes the API's 1,000-row page (Codex review, #334).
  const history = async () => {
    const all: Joined[] = [];
    for (let from = 0; ; from += 1000) {
      const page = await supabase
        .from("nba_player_results")
        .select(JOIN)
        .eq("team", line.team)
        .eq("played", true)
        .eq("nba_game_results.nba_games.season", game.season!)
        .eq("nba_game_results.nba_games.season_type", game.season_type!)
        .lt("nba_game_results.nba_games.tipoff", game.tipoff)
        .order("game_id")
        .order("athlete_id")
        .range(from, from + 999);
      if (page.error) throw page.error;
      all.push(...((page.data || []) as unknown as Joined[]));
      if ((page.data || []).length < 1000) return all;
    }
  };
  const [rows, reports] = await Promise.all([
    history(),
    supabase
      .from("nba_observations")
      .select("recorded_at,observed_at,payload")
      .eq("game_id", game.id)
      .eq("kind", "injury")
      .order("recorded_at", { ascending: false })
      .limit(500),
  ]);
  if (reports.error) return null;
  const ids = [...new Set(rows.map((r) => r.game_id))];
  const confirmed = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const progress = await supabase
      .from("nba_result_progress")
      .select("game_id,status")
      .in("game_id", ids.slice(i, i + 200))
      .limit(200);
    if (progress.error) return null;
    for (const p of progress.data || [])
      if (p.status === "FINAL") confirmed.add(p.game_id);
  }
  const lines = seasonLines(
    boxRowsFromGames(
      rows
        .filter((r) => confirmed.has(r.game_id))
        .map(({ nba_game_results, ...r }) => ({
          ...r,
          ...nba_game_results.nba_games,
        })),
      new Map(),
    ),
  );
  const injuries = latestInjuries(
    (reports.data || []) as Parameters<typeof latestInjuries>[0],
  );
  return tonightAvailability(line, lines, injuries, game.tipoff);
}
type Joined = Omit<
  JoinedBoxRow,
  | "tipoff"
  | "away_team"
  | "home_team"
  | "away_abbreviation"
  | "home_abbreviation"
> & {
  nba_game_results: {
    nba_games: {
      tipoff: string;
      away_team: string;
      home_team: string;
      away_abbreviation: string | null;
      home_abbreviation: string | null;
    };
  };
};

/**
 * The prop game-log card for one points or rebounds prop in a game's research panel. Loads on
 * open: the player's games this season and phase before this tip (matched by the same name key
 * as recorded form, refused when the name matches more than one player), usage and defense vs
 * position.
 */
export default function NbaGamePropCard({
  game,
  player,
  market,
  point,
  over,
  under,
  book,
}: {
  game: NbaGame;
  player: string;
  market: Market;
  point: number;
  over: number | null;
  under: number | null;
  book: string;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!open) return;
    let live = true;
    async function load() {
      setError("");
      setData(null);
      try {
        if (game.season === null || game.season_type === null)
          throw new Error("Season phase unavailable");
        const key = await supabase.rpc("nba_name_key", { n: player });
        if (key.error || !key.data)
          throw new Error("Player identity unavailable");
        const rows = await supabase
          .from("nba_player_results")
          .select(
            "game_id,athlete_id,player,team,played,minutes,points,rebounds,assists,threes,position,nba_game_results!inner(nba_games!inner(tipoff,season,season_type,away_team,home_team,away_abbreviation,home_abbreviation))",
          )
          .eq("name_key", key.data)
          .eq("played", true)
          .eq("nba_game_results.nba_games.season", game.season)
          .eq("nba_game_results.nba_games.season_type", game.season_type)
          .lt("nba_game_results.nba_games.tipoff", game.tipoff)
          .order("game_id")
          .limit(120);
        if (rows.error) throw rows.error;
        const recorded = (rows.data || []) as unknown as Joined[];
        if (recorded.length === 120)
          throw new Error("History exceeded safe window");
        // Confirmed results only, as recorded form counts them. Minor ESPN revisions keep a game
        // FINAL (20261118010000); a game still in CONFLICT has a larger dispute and does not count.
        const progress = recorded.length
          ? await supabase
              .from("nba_result_progress")
              .select("game_id,status")
              .in(
                "game_id",
                recorded.map((r) => r.game_id),
              )
              .limit(200)
          : { data: [], error: null };
        if (progress.error) throw progress.error;
        const confirmed = new Set(
          (progress.data || [])
            .filter((p) => p.status === "FINAL")
            .map((p) => p.game_id),
        );
        const list = recorded.filter((r) => confirmed.has(r.game_id));
        const ids = new Set(list.map((r) => String(r.athlete_id)));
        if (ids.size > 1) throw new Error("Ambiguous player identity");
        if (!ids.size) throw new Error("No recorded games");
        // Defense vs position covers the whole season so far, so once this game has started it
        // would include this game and later ones: no matchup adjustment then.
        const pregame = Date.parse(game.tipoff) > Date.now();
        const [u, d] = await Promise.all([
          supabase.rpc("nba_player_usage", { p_athletes: [...ids] }),
          pregame
            ? supabase.rpc("nba_defense_vs_position", {
                p_season: game.season,
              })
            : Promise.resolve({ data: [], error: null }),
        ]);
        const usage = new Map<string, number>();
        for (const r of (u.error ? [] : u.data || []) as {
          game_id: string;
          athlete_id: string;
          usage: number | string;
        }[])
          usage.set(`${r.game_id}:${r.athlete_id}`, Number(r.usage));
        const [line] = seasonLines(
          boxRowsFromGames(
            list.map(({ nba_game_results, ...r }) => ({
              ...r,
              ...nba_game_results.nba_games,
            })),
            usage,
          ),
        );
        const [trend] = propTrends(
          [{ player: line.player, market, line: point, over, under }],
          [line],
        );
        const defense = ((d.error ? [] : d.data || []) as DefenseRow[]).map(
          (r) => ({
            ...r,
            points: Number(r.points),
            rebounds: Number(r.rebounds),
          }),
        );
        const availability = pregame
          ? await teamAvailability(line, {
              id: game.id,
              season: game.season,
              season_type: game.season_type,
              tipoff: game.tipoff,
            }).catch(() => null)
          : null;
        if (live) setData({ line, trend, defense, availability });
      } catch (e) {
        if (live)
          setError(
            e instanceof Error && e.message === "No recorded games"
              ? "No recorded games for this player this season yet."
              : "The game log could not load, or the player's name matches more than one player.",
          );
      }
    }
    void load();
    return () => {
      live = false;
    };
  }, [
    open,
    retry,
    player,
    market,
    point,
    over,
    under,
    game.id,
    game.season,
    game.season_type,
    game.tipoff,
  ]);

  const home = data ? data.line.team === game.home_team : false;
  return (
    <details
      className="nba-form npc-game"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>Game log &amp; estimate · {player}</summary>
      {open && (
        <div className="nbar">
          {!data && !error && <p role="status">Loading game log…</p>}
          {error && (
            <p role="alert">
              {error}{" "}
              <button type="button" onClick={() => setRetry((n) => n + 1)}>
                Retry
              </button>
            </p>
          )}
          {data && (
            <NbaPropCard
              trend={data.trend}
              player={data.line}
              availability={data.availability}
              defense={data.defense}
              book={book}
              tonight={{
                tipoff: game.tipoff,
                home,
                opponent:
                  (home ? game.away_abbreviation : game.home_abbreviation) ||
                  (home ? game.away_team : game.home_team),
                defense: home ? game.away_team : game.home_team,
              }}
            />
          )}
        </div>
      )}
    </details>
  );
}

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Market } from "./nba-research-tab";

type Appearance = {
  points: number;
  rebounds: number;
  minutes: number | null;
};

type Match = {
  tipoff: string;
  result: { source_url: string; player: Appearance[] };
};

export function lastOpponentResult(matches: Match[], market: Market, line: number) {
  const latest = matches.reduce<Match | null>(
    (best, match) => !best || Date.parse(match.tipoff) > Date.parse(best.tipoff) ? match : best,
    null,
  );
  const player = latest?.result.player[0];
  if (!latest || !player) return null;
  const value = market === "player_points" ? player.points : player.rebounds;
  return {
    at: latest.tipoff,
    value,
    minutes: player.minutes,
    source: latest.result.source_url,
    comparison: value === line ? "matched" : value > line ? "above" : "below",
  };
}

/** Read both venues using the player's historical team side, including prior seasons. */
export async function loadLastOpponent(
  client: SupabaseClient,
  athleteId: string,
  opponent: string,
  tipoff: string,
  market: Market,
  line: number,
  signal: AbortSignal,
) {
  const cutoff = new Date(Math.min(Date.now(), Date.parse(tipoff))).toISOString();
  const results = await Promise.all((["home", "away"] as const).map(async (side) => {
    const { data, error } = await client
      .from("nba_games")
      .select("tipoff,progress:nba_result_progress!inner(status),result:nba_game_results!inner(source_url,player:nba_player_results!inner(points,rebounds,minutes))")
      .eq("progress.status", "FINAL")
      .eq(side === "home" ? "away_team" : "home_team", opponent)
      .eq("result.player.side", side)
      .eq("result.player.athlete_id", athleteId)
      .eq("result.player.played", true)
      .lt("tipoff", cutoff)
      .order("tipoff", { ascending: false })
      .order("id")
      .limit(1)
      .abortSignal(signal)
      .returns<Match[]>();
    if (error) throw error;
    return data ?? [];
  }));
  return lastOpponentResult(results.flat(), market, line);
}

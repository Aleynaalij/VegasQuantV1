import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Season box scores and three-point attempts for everyone who has played for tonight's teams.
 *
 * Every visitor to Home or the NBA desk needs the same few thousand rows, and reading them per
 * visitor (about 20 requests and 1.3 MB each) overloaded the production database on Dec 25. The
 * browser now gets them from /api/nba/box, cached at the edge, and this is the one reader both the
 * route and the direct fallback use. The rows are public (guests read them with the publishable key).
 */
export type BoxResultRow = {
  game_id: string;
  athlete_id: string | number;
  player: string;
  team: string;
  played: boolean;
  minutes: number | null;
  points: number | null;
  rebounds: number | null;
  assists: number | null;
  threes: number | null;
  position: string | null;
};
export type NbaBox = {
  box: BoxResultRow[];
  /** [game_id, athlete_id, attempts] */
  attempts: [string, string, number][];
};

const COLUMNS =
  "game_id,athlete_id,player,team,played,minutes,points,rebounds,assists,threes,position";

async function all<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
) {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const r = await page(from, from + 999);
    if (r.error) throw r.error;
    rows.push(...(r.data || []));
    if ((r.data || []).length < 1000) return rows;
  }
}

/** Team names as nba_games stores them ("Boston Celtics"), sorted so one slate has one cache key. */
export const boxTeams = (teams: readonly string[]) => [...new Set(teams)].sort();
export const validBoxTeam = (team: string) => /^[A-Za-z0-9 .'&-]{2,40}$/.test(team);

export async function readNbaBox(
  client: SupabaseClient,
  teams: readonly string[],
): Promise<NbaBox> {
  const onTeams = await all<{ athlete_id: string | number }>((from, to) =>
    client
      .from("nba_player_results")
      .select("athlete_id")
      .in("team", [...teams])
      .eq("played", true)
      .order("game_id")
      .order("athlete_id")
      .range(from, to),
  );
  // Everyone who has played for tonight's teams, then each of those players' full history (traded
  // players keep the games they played elsewhere).
  const athletes = [...new Set(onTeams.map((r) => String(r.athlete_id)))];
  const box: BoxResultRow[] = [];
  const attempts: NbaBox["attempts"] = [];
  for (let i = 0; i < athletes.length; i += 150) {
    const ids = athletes.slice(i, i + 150);
    const [shots, results] = await Promise.all([
      all<{ game_id: string; athlete_id: string | number; attempts: number }>((from, to) =>
        client
          .from("nba_player_three_attempts")
          .select("game_id,athlete_id,attempts")
          .in("athlete_id", ids)
          .order("game_id")
          .order("athlete_id")
          .range(from, to),
      ),
      all<BoxResultRow>((from, to) =>
        client
          .from("nba_player_results")
          .select(COLUMNS)
          .in("athlete_id", ids)
          .eq("played", true)
          .order("game_id")
          .order("athlete_id")
          .range(from, to),
      ),
    ]);
    for (const a of shots) attempts.push([a.game_id, String(a.athlete_id), a.attempts]);
    box.push(...results);
  }
  return { box, attempts };
}

/** In the browser, read the shared edge-cached copy; anywhere else, or if it fails, read directly. */
export async function loadNbaBox(
  client: SupabaseClient,
  teams: readonly string[],
  shared: boolean,
): Promise<NbaBox> {
  const sorted = boxTeams(teams);
  if (shared && typeof window !== "undefined" && sorted.every(validBoxTeam)) {
    try {
      const q = new URLSearchParams();
      for (const t of sorted) q.append("team", t);
      const res = await fetch(`/api/nba/box?${q}`, { signal: AbortSignal.timeout(15000) });
      if (res.ok) {
        const body = (await res.json()) as Partial<NbaBox>;
        if (Array.isArray(body.box) && Array.isArray(body.attempts))
          return { box: body.box, attempts: body.attempts };
      }
    } catch {
      // Fall through to the direct read below.
    }
  }
  return readNbaBox(client, sorted);
}

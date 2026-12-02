/**
 * Pregame player lines for the halftime reads: FanDuel's last quote before the start, per player
 * and market. NBA reads nba_observations (prop snapshots), NFL reads source_observations (odds).
 * Both are member reads under RLS: visitors get none, and the hub shows the box score alone.
 */
import { supabase } from "./supabase";
import { READ_MARKETS, type PregameLine } from "./halftime-reads";

type Outcome = { name?: string; description?: string; point?: number; price?: number };
type Snapshot = { recorded_at: string; payload: { book?: string; market?: string; outcomes?: Outcome[] } | null };

/** The newest pregame Over per player and market, from snapshots newest first. Pure. */
export function latestPregameLines(snapshots: Snapshot[], start: string, book = "FanDuel"): PregameLine[] {
  const cutoff = Date.parse(start);
  const seen = new Map<string, PregameLine>();
  const sorted = [...snapshots].sort((a, b) => Date.parse(b.recorded_at) - Date.parse(a.recorded_at));
  for (const s of sorted) {
    const p = s.payload || {};
    if (p.book !== book || !p.market || !READ_MARKETS[p.market]) continue;
    if (!(Date.parse(s.recorded_at) < cutoff)) continue;
    for (const o of p.outcomes || []) {
      if (o.name !== "Over" || !o.description || typeof o.point !== "number") continue;
      const key = `${p.market}|${o.description}`;
      if (!seen.has(key))
        seen.set(key, {
          player: o.description,
          market: p.market,
          line: o.point,
          price: typeof o.price === "number" ? o.price : null,
        });
    }
  }
  return [...seen.values()];
}

/** Pregame lines for one game: NBA by nba_games id, NFL by games id. Empty on any error. */
export async function loadPregameLines(
  sport: "nba" | "nfl",
  gameId: string,
  start: string,
): Promise<PregameLine[]> {
  const table = sport === "nba" ? "nba_observations" : "source_observations";
  const kind = sport === "nba" ? "prop" : "odds";
  // Each snapshot holds one market for every player, so the newest few hundred FanDuel prop
  // snapshots before the start cover the board.
  const { data, error } = await supabase
    .from(table)
    .select("recorded_at,payload")
    .eq("game_id", gameId)
    .eq("kind", kind)
    .eq("payload->>book", "FanDuel")
    .in("payload->>market", Object.keys(READ_MARKETS))
    .lt("recorded_at", start)
    .order("recorded_at", { ascending: false })
    .limit(300);
  if (error) return [];
  const rows = (data || []) as Snapshot[];
  return latestPregameLines(rows, start);
}

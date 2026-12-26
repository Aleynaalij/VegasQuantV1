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

/** Hard bounds on one origin read: tonight's teams can't have more players than this. */
export const MAX_BOX_ATHLETES = 900;

export async function readNbaBox(
  client: SupabaseClient,
  teams: readonly string[],
  signal?: AbortSignal,
): Promise<NbaBox> {
  const onTeams = await all<{ athlete_id: string | number }>((from, to) => {
    const q = client
      .from("nba_player_results")
      .select("athlete_id")
      .in("team", [...teams])
      .eq("played", true)
      .order("game_id")
      .order("athlete_id")
      .range(from, to);
    return signal ? q.abortSignal(signal) : q;
  });
  // Everyone who has played for tonight's teams, then each of those players' full history (traded
  // players keep the games they played elsewhere).
  const athletes = [...new Set(onTeams.map((r) => String(r.athlete_id)))].slice(
    0,
    MAX_BOX_ATHLETES,
  );
  const box: BoxResultRow[] = [];
  const attempts: NbaBox["attempts"] = [];
  for (let i = 0; i < athletes.length; i += 150) {
    const ids = athletes.slice(i, i + 150);
    const [shots, results] = await Promise.all([
      all<{ game_id: string; athlete_id: string | number; attempts: number }>((from, to) => {
        const q = client
          .from("nba_player_three_attempts")
          .select("game_id,athlete_id,attempts")
          .in("athlete_id", ids)
          .order("game_id")
          .order("athlete_id")
          .range(from, to);
        return signal ? q.abortSignal(signal) : q;
      }),
      all<BoxResultRow>((from, to) => {
        const q = client
          .from("nba_player_results")
          .select(COLUMNS)
          .in("athlete_id", ids)
          .eq("played", true)
          .order("game_id")
          .order("athlete_id")
          .range(from, to);
        return signal ? q.abortSignal(signal) : q;
      }),
    ]);
    for (const a of shots) attempts.push([a.game_id, String(a.athlete_id), a.attempts]);
    box.push(...results);
  }
  return { box, attempts };
}

const isRow = (r: unknown): r is BoxResultRow => {
  if (!r || typeof r !== "object") return false;
  const o = r as Record<string, unknown>;
  const num = (v: unknown) => v === null || (typeof v === "number" && Number.isFinite(v));
  return (
    typeof o.game_id === "string" &&
    (typeof o.athlete_id === "string" || typeof o.athlete_id === "number") &&
    typeof o.player === "string" &&
    typeof o.team === "string" &&
    typeof o.played === "boolean" &&
    [o.minutes, o.points, o.rebounds, o.assists, o.threes].every(num) &&
    (o.position === null || typeof o.position === "string")
  );
};
const isAttempt = (a: unknown): a is [string, string, number] =>
  Array.isArray(a) &&
  a.length === 3 &&
  typeof a[0] === "string" &&
  typeof a[1] === "string" &&
  typeof a[2] === "number" &&
  Number.isFinite(a[2]);

/** A shared copy is used only when every row has the shape the projections need. */
export function parseNbaBox(body: unknown): NbaBox | null {
  if (!body || typeof body !== "object") return null;
  const { box, attempts } = body as Partial<NbaBox>;
  if (!Array.isArray(box) || !Array.isArray(attempts)) return null;
  if (!box.every(isRow) || !attempts.every(isAttempt)) return null;
  return { box, attempts };
}

/**
 * One read per slate per tab: Home, the props board and the player page share it, and it is reused
 * for five minutes (the edge cache's own freshness). The same memo bounds the fallback: if the
 * shared copy fails, a tab makes at most one direct database read per slate per five minutes,
 * never one per component or retry.
 */
const MEMO_MS = 5 * 60 * 1000;
/** After a failed read, callers get the same failure for this long instead of retrying at once. */
export const FAILURE_COOLDOWN_MS = 60 * 1000;
/** How long the browser waits for the shared copy. */
export const SHARED_WAIT_MS = 15000;
/**
 * Longest one origin read in /api/nba/box may run before it is abandoned (the edge keeps serving
 * stale meanwhile). Shorter than SHARED_WAIT_MS, so a slow origin read has ended before any browser
 * falls back to its own direct read: the two never hit the database at once.
 */
export const ORIGIN_DEADLINE_MS = 12000;
const memo = new Map<string, { at: number; value: Promise<NbaBox>; failedAt?: number }>();

/** Test hook: forget memoized reads. */
export function resetNbaBoxMemo() {
  memo.clear();
}

async function sharedOrDirect(
  client: SupabaseClient,
  sorted: string[],
): Promise<NbaBox> {
  try {
    const q = new URLSearchParams();
    for (const t of sorted) q.append("team", t);
    const res = await fetch(`/api/nba/box?${q}`, { signal: AbortSignal.timeout(SHARED_WAIT_MS) });
    if (res.ok) {
      const parsed = parseNbaBox(await res.json());
      if (parsed) return parsed;
    }
  } catch {
    // Fall through to the one direct read below.
  }
  return readNbaBox(client, sorted);
}

/** In the browser, read the shared edge-cached copy; anywhere else, or if it fails, read directly. */
export async function loadNbaBox(
  client: SupabaseClient,
  teams: readonly string[],
  shared: boolean,
): Promise<NbaBox> {
  const sorted = boxTeams(teams);
  if (!(shared && typeof window !== "undefined" && sorted.every(validBoxTeam)))
    return readNbaBox(client, sorted);
  const key = sorted.join("|");
  const hit = memo.get(key);
  const now = Date.now();
  if (hit) {
    if (hit.failedAt === undefined ? now - hit.at < MEMO_MS : now - hit.failedAt < FAILURE_COOLDOWN_MS)
      return hit.value;
  }
  const value = sharedOrDirect(client, sorted);
  const entry: { at: number; value: Promise<NbaBox>; failedAt?: number } = { at: now, value };
  memo.set(key, entry);
  // A failed read is kept only for the cooldown, so callers retry once a minute, not in a burst.
  value.catch(() => {
    entry.failedAt = Date.now();
  });
  return value;
}

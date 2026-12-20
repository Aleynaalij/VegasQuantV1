import { gameHubPath } from "./game-hub-path";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { nhlBuilderMarkets, nhlPregameGames } from "./builder-markets";
import { playerKey } from "./nhl-projection";
import { buildCheatSheetRow } from "./nba-cheat-sheet-scoring";
import type {
  CheatSheetPayload,
  CheatSheetRow,
} from "./nba-cheat-sheet-contract";
import type { SportPage } from "./sport-contract";

/** FanDuel skater props the stored box scores can settle (no assists are stored, so no points). */
const STATS = {
  SOG: { market: "shots", raw: "player_shots_on_goal" },
  GOALS: { market: "goals", raw: "player_goals" },
} as const;
type Stat = keyof typeof STATS;

export type NhlSkater = { game_id: string; athlete_id: string; player: string };
export type NhlSheetLine = {
  gameId: string;
  slug: string;
  matchup: string;
  athleteId: string;
  player: string;
  market: "shots" | "goals";
  line: number;
  over: number;
  under: number;
  observedAt: string;
};

const slateDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Tonight's NHL lines with verified identity and current team.
 *
 * The slate is the Eastern date of the next game that hasn't started, so it rolls to tomorrow
 * after the last puck drop. FanDuel names the player only. A line counts only when the name maps to
 * exactly one skater who has played for either team this season, and no other game tonight lists
 * him. Playing for a team earlier is not proof he's still there; the book listing him in tonight's
 * game is. Everyone else is left out and counted.
 */
export function nhlSheetLines(
  page: SportPage,
  skaters: readonly NhlSkater[],
  asOf: number,
) {
  const pregame = [...nhlPregameGames(page, asOf)].sort((a, b) =>
    a.start_time.localeCompare(b.start_time),
  );
  const slate = slateDate.format(
    pregame.length ? new Date(pregame[0].start_time) : new Date(asOf),
  );
  const games = new Map(
    pregame
      .filter((g) => slateDate.format(new Date(g.start_time)) === slate)
      .map((g) => [g.id, g]),
  );
  // The market rows each line came from: newest FanDuel observation per game and market.
  const observed = new Map<string, string>();
  for (const m of page.markets ?? []) {
    if (m.sport !== "nhl" || m.book !== "FanDuel") continue;
    const k = `${m.game_id}|${m.market}`;
    const old = observed.get(k);
    if (!old || Date.parse(m.observed_at) > Date.parse(old))
      observed.set(k, m.observed_at);
  }
  const pool = new Map<string, Set<string>>();
  for (const s of skaters) {
    if (!games.has(s.game_id)) continue;
    const k = `${s.game_id}:${playerKey(s.player)}`;
    pool.set(k, (pool.get(k) ?? new Set()).add(s.athlete_id));
  }
  const unresolved = new Set<string>();
  const found: (Omit<NhlSheetLine, "athleteId"> & { athleteId: string })[] =
    [];
  const listedIn = new Map<string, Set<string>>();
  for (const leg of nhlBuilderMarkets(page, asOf)) {
    if (!Object.hasOwn(STATS, leg.stat)) continue;
    const stat = STATS[leg.stat as Stat];
    const gameId = leg.key.split("|")[0];
    const game = games.get(gameId);
    const at = observed.get(`${gameId}|${stat.raw}`);
    if (!game || !at || leg.over === null || leg.under === null) continue;
    const name = `${gameId}:${playerKey(leg.player)}`;
    const ids = pool.get(name);
    if (ids?.size !== 1) {
      unresolved.add(name);
      continue;
    }
    const [athleteId] = ids;
    listedIn.set(athleteId, (listedIn.get(athleteId) ?? new Set()).add(gameId));
    found.push({
      gameId,
      slug: game.slug,
      matchup: `${game.away.abbreviation} @ ${game.home.abbreviation}`,
      athleteId,
      player: leg.player,
      market: stat.market,
      line: leg.line,
      over: leg.over,
      under: leg.under,
      observedAt: at,
    });
  }
  const twice = [...listedIn].filter(([, at]) => at.size > 1).map(([id]) => id);
  const lines = found.filter((l) => !twice.includes(l.athleteId));
  return {
    slate,
    lines,
    unverified: unresolved.size + twice.length,
  };
}

type Appearance = { game_id: string; shots: number; goals: number; at: string };

async function pages<T>(
  read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const r = await read(from, from + 999);
    if (r.error) throw r.error;
    out.push(...(r.data ?? []));
    if ((r.data ?? []).length < 1000) return out;
  }
}

export async function loadNhlCheatSheet(
  db: SupabaseClient,
  asOf = Date.now(),
): Promise<CheatSheetPayload> {
  const [home, inputs] = await Promise.all([
    db.rpc("sports_home", { p_sport: "nhl", p_days: 2 }),
    db.rpc("nhl_projection_inputs", { p_hours: 48 }),
  ]);
  if (home.error || inputs.error) throw home.error ?? inputs.error;
  const page = home.data as SportPage | null;
  if (page?.version !== 1 || page.sport !== "nhl" || page.access !== true)
    throw Error("NHL research is unavailable.");
  const skaters = ((inputs.data as { skaters?: NhlSkater[] } | null)?.skaters ??
    []) as NhlSkater[];
  const { slate, lines, unverified } = nhlSheetLines(page, skaters, asOf);
  // Recent form by stable athlete ID, across every team he has played for; recorded finals only.
  const athletes = [...new Set(lines.map((l) => l.athleteId))];
  const history = new Map<string, Appearance[]>();
  for (let i = 0; i < athletes.length; i += 20) {
    const chunk = athletes.slice(i, i + 20);
    const rows = await pages<{
      game_id: string;
      athlete_id: string;
      shots: number;
      goals: number;
      sports_games: { start_time: string } | null;
    }>((from, to) =>
      db
        .from("nhl_skater_games")
        .select("game_id,athlete_id,shots,goals,sports_games!inner(start_time)")
        .in("athlete_id", chunk)
        .order("game_id")
        .order("athlete_id")
        .range(from, to) as unknown as PromiseLike<{
        data: never[] | null;
        error: unknown;
      }>,
    );
    const ids = [...new Set(rows.map((r) => r.game_id))];
    const finals = new Set<string>();
    for (let j = 0; j < ids.length; j += 150) {
      const f = await db
        .from("sports_result_progress")
        .select("game_id")
        .eq("status", "FINAL")
        .in("game_id", ids.slice(j, j + 150));
      if (f.error) throw f.error;
      for (const r of f.data ?? []) finals.add(r.game_id);
    }
    for (const r of rows) {
      const at = r.sports_games?.start_time;
      if (!at || !finals.has(r.game_id)) continue;
      history.set(r.athlete_id, [
        ...(history.get(r.athlete_id) ?? []),
        { game_id: r.game_id, shots: r.shots, goals: r.goals, at },
      ]);
    }
  }
  const rows: CheatSheetRow[] = [];
  for (const l of lines) {
    const games = history.get(l.athleteId) ?? [];
    for (const side of ["over", "under"] as const) {
      const score = buildCheatSheetRow(
        {
          gameId: l.gameId,
          athleteId: l.athleteId,
          period: "full",
          market: l.market,
          side,
          line: l.line,
          quote: {
            book: "FanDuel",
            price: side === "over" ? l.over : l.under,
            observedAt: l.observedAt,
          },
        },
        games.map((g) => ({
          athleteId: l.athleteId,
          gameId: g.game_id,
          completedAt: g.at,
          market: l.market,
          period: "full",
          value: l.market === "shots" ? g.shots : g.goals,
        })),
        // nhlBuilderMarkets already keeps only lines that are current right now.
        { asOf, maxAgeMs: Number.MAX_SAFE_INTEGER },
      );
      if (!score || score.status === "unavailable") continue;
      const row = {
        gameId: l.gameId,
        period: "full" as const,
        market: l.market,
        side,
        line: l.line,
        player: l.player,
        matchup: l.matchup,
        book: score.book,
        observedAt: score.observedAt,
        price: score.price,
        hits: score.hits,
        misses: score.misses,
        pushes: score.pushes,
        sample: score.sample,
        status: score.status,
      };
      const id = createHash("sha256")
        .update(JSON.stringify(["nhl", l.athleteId, row]))
        .digest("base64url")
        .slice(0, 24);
      rows.push({ ...row, id, href: gameHubPath("nhl", l.slug) });
    }
  }
  rows.sort(
    (a, b) =>
      Number(b.status === "current") - Number(a.status === "current") ||
      b.sample - a.sample ||
      a.player.localeCompare(b.player) ||
      a.id.localeCompare(b.id),
  );
  return { slate, rows, teamUnverified: unverified };
}

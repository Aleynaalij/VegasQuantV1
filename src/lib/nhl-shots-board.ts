/**
 * The NHL desk's Shots on goal tab: every skater with a current FanDuel shots-on-goal line,
 * grouped by game, with VQ's projected shots beside the line when there is one.
 *
 * A row shows only under the same rule as the player cards (`sogLineFor`): both sides current
 * from FanDuel's newest pull, one line for him in that game, and exactly one skater of that name
 * on the game's roster. So the tab never shows a line the cards would hide.
 */
import { nhlBuilderMarkets, nhlPregameGames } from "./builder-markets";
import { nhlSogLines, sogLineFor, type SogLine } from "./nhl-sog-lines";
import { projectionFor, type Projection } from "./nhl-projection";
import type { SportPage } from "./sport-contract";

export type ShotsRow = SogLine & {
  player: string;
  /** VQ projected shots and expected ice time, or null when he has no projection. */
  projected: { shots: number; toi: number } | null;
};

export type ShotsGame = {
  gameId: string;
  /** The game's slug for its Game Room, or null when the schedule has no such game. */
  slug: string | null;
  /** "Boston Bruins @ Toronto Maple Leafs". */
  game: string;
  tipoff: string;
  rows: ShotsRow[];
};

export function nhlShotsBoard(
  page: SportPage | null | undefined,
  roster: Map<string, number>,
  projections: Map<string, Projection>,
  now: number,
): ShotsGame[] {
  if (!page) return [];
  const lines = nhlSogLines(page, now);
  const games = new Map<string, ShotsGame>();
  const seen = new Set<string>();
  for (const leg of nhlBuilderMarkets(page, now)) {
    if (leg.stat !== "SOG") continue;
    const gameId = leg.key.split("|")[0];
    if (!gameId) continue;
    const line = sogLineFor(lines, roster, gameId, leg.player, now);
    if (!line) continue;
    const once = `${gameId}:${leg.player.trim().toLowerCase()}`;
    if (seen.has(once)) continue;
    seen.add(once);
    const p = projectionFor(projections, gameId, leg.player);
    const g = games.get(gameId) ?? {
      gameId,
      slug: page.games.find((x) => x.id === gameId)?.slug ?? null,
      game: leg.game,
      tipoff: leg.tipoff,
      rows: [],
    };
    g.rows.push({
      ...line,
      player: leg.player,
      projected: p ? { shots: p.shots, toi: p.toi } : null,
    });
    games.set(gameId, g);
  }
  // Earliest puck drop first; inside a game, the highest line first, then by name.
  return [...games.values()]
    .map((g) => ({
      ...g,
      rows: g.rows.sort(
        (a, b) => b.line - a.line || a.player.localeCompare(b.player),
      ),
    }))
    .sort(
      (a, b) =>
        Date.parse(a.tipoff) - Date.parse(b.tipoff) ||
        a.game.localeCompare(b.game),
    );
}

/** Count only games with visible, eligible rows, not raw/stale provider records. */
export function nhlShotsCoverage(
  page: SportPage,
  board: ShotsGame[],
  now: number,
) {
  const upcoming = new Set(nhlPregameGames(page, now).map((g) => g.id));
  const covered = new Set(
    board
      .filter((g) => g.rows.length && upcoming.has(g.gameId))
      .map((g) => g.gameId),
  );
  return { covered: covered.size, upcoming: upcoming.size };
}

export function nhlShotsCoverageText({
  covered,
  upcoming,
}: ReturnType<typeof nhlShotsCoverage>) {
  if (!upcoming) return "No upcoming games on this board.";
  if (!covered)
    return `No current FanDuel shots lines for the ${upcoming} upcoming ${upcoming === 1 ? "game" : "games"} on this board.`;
  return `Current FanDuel shots lines for ${covered} of ${upcoming} upcoming ${upcoming === 1 ? "game" : "games"}.`;
}

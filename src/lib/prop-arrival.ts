import type { PropRow } from "./nba-props";

export type PropArrival = {
  q: string | null;
  game: string | null;
  stat: string | null;
};

const MARKET = { pts: "player_points", reb: "player_rebounds" } as const;

/**
 * The one row a deep link (Home's prop cards) points at: the exact player name, narrowed by the
 * game and stat when the link carries them. Null unless exactly one row matches, so a loose
 * search never claims to be the line someone clicked.
 */
export function arrivalRow(
  rows: PropRow[],
  { q, game, stat }: PropArrival,
): PropRow | null {
  const name = q?.trim().toLowerCase();
  if (!name) return null;
  const market = stat === "pts" || stat === "reb" ? MARKET[stat] : null;
  const hits = rows.filter(
    (r) =>
      r.trend.player.toLowerCase() === name &&
      (!game || r.game.id === game) &&
      (!market || r.trend.market === market),
  );
  return hits.length === 1 ? hits[0] : null;
}

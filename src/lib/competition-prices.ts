import type { QuoteRow } from "./best-price";
import type { SportGame } from "./sport-contract";
import { matchState, matchLines, matchProps } from "./soccer-desk";
import type { Competition } from "./soccer-competitions";
export type Binding = { id: string; game: SportGame; rows: QuoteRow[] };
export function boundPrices(
  league: Competition,
  g: SportGame,
  data: Binding[],
  now: number,
) {
  if (
    league === "eng.1" ||
    g.id !== league + ":" + g.provider_id ||
    g.start_time_tbd ||
    matchState(g, now) !== "upcoming" ||
    Date.parse(g.start_time) > now + 7 * 86400000
  )
    return null;
  const candidates = data.filter((x) => x?.game?.id === g.id);
  if (candidates.length !== 1) return null;
  const { id, game, rows } = candidates[0];
  if (
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) ||
    game.provider_id !== g.provider_id ||
    game.start_time !== g.start_time ||
    game.home.provider_id !== g.home.provider_id ||
    game.away.provider_id !== g.away.provider_id ||
    !Array.isArray(rows) ||
    rows.some((r) => r.game_id !== id)
  )
    return null;
  const props = matchProps(rows, id, now);
  return {
    match: {
      game: { ...g, id },
      state: "upcoming" as const,
      ...matchLines(rows, id, now),
    },
    rows,
    hasProps: !!(
      props.scorers.length +
      props.shots.length +
      props.assists.length
    ),
  };
}

import type { QuoteRow } from "./best-price";
import type { SportGame } from "./sport-contract";
import { matchState, matchLines, matchProps, type SoccerMatch } from "./soccer-desk";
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
    !Number.isFinite(Date.parse(game.start_time)) ||
    Date.parse(game.start_time) !== Date.parse(g.start_time) ||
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
/**
 * The league's matches in the Premier League matchday's shape: every fixture on the board, with
 * best prices on the upcoming ones a sportsbook has quoted. A priced match takes its binding id,
 * which keys its quote rows; matches without a verified binding keep the board's id and no prices.
 */
export function competitionMatches(
  league: Competition,
  games: SportGame[],
  data: Binding[] | null,
  now: number,
) {
  const matches: SoccerMatch[] = [];
  const rows: QuoteRow[] = [];
  for (const g of games) {
    const bound = data ? boundPrices(league, g, data, now) : null;
    if (bound) {
      matches.push(bound.match);
      rows.push(...bound.rows);
    } else matches.push({ game: g, state: matchState(g, now), result: null, total: null });
  }
  return { matches, rows };
}

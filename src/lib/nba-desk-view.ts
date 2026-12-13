import { teamPace, type TeamBoxRow } from "./nba-court";
import { legClosed, type SlipLeg } from "./lay-slip";
import type { NbaGame } from "./nba-board";
import { nbaWhen } from "./nba-home";
import { gameLines, nbaSlateGame, type NbaQuoteRow } from "./nba-slate";

export function deskSlipState(
  legs: SlipLeg[],
  dismissed: SlipLeg[],
  now: number,
) {
  const active = legs.filter((leg) => !legClosed(leg, now));
  // Removing a leg keeps the other objects intact. Re-adding creates a fresh leg.
  return { active, visible: active.some((leg) => !dismissed.includes(leg)) };
}

export type PlayedBox = {
  away_team: string;
  home_team: string;
  nba_game_results?: { nba_team_box: TeamBoxRow[] } | null;
};
export function confirmedPace(played: Map<string, PlayedBox>) {
  const boxes: TeamBoxRow[] = [];
  for (const [id, g] of played) {
    const pair = g.nba_game_results?.nba_team_box;
    if (
      pair?.length === 2 &&
      pair[0].side !== pair[1].side &&
      pair[0].periods === pair[1].periods &&
      pair.every(
        (b) =>
          b.game_id === id &&
          [b.periods, b.fga, b.fta, b.oreb, b.tov].every(Number.isFinite),
      )
    )
      boxes.push(...pair);
  }
  return teamPace(boxes, played);
}
export function deskGames(games: NbaGame[], anchor?: string) {
  const start = anchor || games[0]?.tipoff;
  if (!start) return [];
  const day = (s: string) =>
    nbaWhen(s, { year: "numeric", month: "numeric", day: "numeric" });
  return games.filter(
    (g) => g.season_type === 2 && day(g.tipoff) === day(start),
  );
}
export function deskMarkets(
  g: NbaGame,
  quotes: Record<string, NbaQuoteRow> | undefined,
  now: number,
) {
  if (
    g.tipoff_tbd ||
    !(Date.parse(g.tipoff) > now) ||
    !["STATUS_SCHEDULED", "scheduled"].includes(g.status || "")
  )
    return null;
  const { spread, total } = gameLines(quotes, nbaSlateGame(g));
  const away = spread.find((o) => o.name === g.away_team),
    home = spread.find((o) => o.name === g.home_team);
  const over = total.find((o) => o.name === "Over"),
    under = total.find((o) => o.name === "Under");
  return {
    spread: away && home && away.point === -home.point! ? [away, home] : [],
    total: over && under && over.point === under.point ? [over, under] : [],
  };
}

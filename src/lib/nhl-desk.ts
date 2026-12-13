import { isLiveStatus, isDoneStatus } from "./desk-stats";
import { nhlBuilderMarkets, nhlRecordedPairs } from "./builder-markets";
import { nhlSogLines, sogLineFor } from "./nhl-sog-lines";
import {
  playerKey,
  projectionFor,
  type ProjectionInputs,
  type Projection,
} from "./nhl-projection";
import { scorerCards } from "./nhl-scorer-cards";
import type { ScorerBoardState, ScorerRead } from "./nhl-scorers";
import type { SportGame, SportPage } from "./sport-contract";
import type { SlipLeg } from "./lay-slip";

export const labels = {
  Anytime: "Anytime goal",
  SOG: "Shots on goal",
  PTS: "Points",
  GOALS: "Goals",
};
export type HockeyRow = {
  key: string;
  game: SportGame;
  player: string;
  team: string | null;
  stat: keyof typeof labels;
  projection: Projection | null;
  quote?: Pick<SlipLeg, "line" | "over" | "under">;
  recordedAt?: string;
  leg?: SlipLeg;
  scorer?: ScorerRead;
};
export const easternDay = (value: string | number) =>
  new Date(value).toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
export function openGame(g: SportGame, now: number) {
  return (
    g.sport === "nhl" &&
    !g.completed &&
    !g.start_time_tbd &&
    Date.parse(g.start_time) > now &&
    !isLiveStatus(g.status) &&
    !isDoneStatus(g.status)
  );
}
export function finderRows(
  page: SportPage,
  games: SportGame[],
  board: ScorerBoardState,
  model: {
    roster: Map<string, number>;
    projections: Map<string, Projection>;
    skaters: ProjectionInputs["skaters"];
  },
  now: number,
) {
  if (!page.access || page.sport !== "nhl") return [];
  const eligible = new Map(
    games.filter((g) => openGame(g, now)).map((g) => [g.id, g]),
  );
  const lines = nhlSogLines(page, now);
  const teams = new Map<string, string | null>();
  for (const s of model.skaters) {
    const key = s.game_id + ":" + playerKey(s.player);
    teams.set(key, teams.has(key) ? null : s.team_id);
  }
  const rows: HockeyRow[] = [];
  const quotes = [
    ...nhlBuilderMarkets(page, now),
    ...nhlRecordedPairs(page, now),
  ];
  const counts = new Map<string, number>();
  for (const q of quotes) {
    if (q.stat !== "SOG") continue;
    const k = q.key.split("|")[0] + ":" + playerKey(q.player);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  for (const leg of quotes) {
    const id = leg.key.split("|")[0],
      game = eligible.get(id);
    if (
      !game ||
      (leg.stat !== "PTS" && leg.stat !== "GOALS" && leg.stat !== "SOG")
    )
      continue;
    if (leg.stat === "SOG") {
      const k = id + ":" + playerKey(leg.player);
      if (counts.get(k) !== 1 || model.roster.get(k) !== 1) continue;
      if (
        !("recordedAt" in leg) &&
        !sogLineFor(lines, model.roster, id, leg.player, now)
      )
        continue;
    }
    const teamId = teams.get(id + ":" + playerKey(leg.player));
    const team =
      [game.away, game.home].find((t) => t.provider_id === teamId)
        ?.abbreviation ?? null;
    const projection =
      leg.stat === "SOG"
        ? projectionFor(model.projections, id, leg.player)
        : null;
    rows.push({
      key: leg.key,
      game,
      team,
      player: leg.player,
      quote: { line: leg.line, over: leg.over, under: leg.under },
      ...("recordedAt" in leg ? { recordedAt: leg.recordedAt } : { leg }),
      stat: leg.stat,
      projection,
    });
  }
  for (const { read: r, currentUntil } of scorerCards(
    board.rows,
    now,
    board.failed,
    Infinity,
  )) {
    const game = eligible.get(r.game_id);
    if (
      !game ||
      !(Date.parse(r.observed_at) <= now) ||
      !(Date.parse(r.expires_at ?? "") > Date.parse(r.observed_at)) ||
      !Number.isInteger(r.odds) ||
      Math.abs(r.odds) < 100 ||
      Date.parse(game.start_time) !== Date.parse(r.start_time)
    )
      continue;
    const p = projectionFor(model.projections, game.id, r.player);
    rows.push({
      key: game.id + "|anytime|" + r.player,
      game,
      player: r.player,
      team: r.team_abbr,
      stat: "Anytime",
      scorer: r,
      recordedAt: currentUntil ? undefined : r.observed_at,
      projection:
        p && (!r.athlete_id || r.athlete_id === p.athleteId) ? p : null,
    });
  }
  return rows.sort(
    (a, b) =>
      Number(!!a.recordedAt) - Number(!!b.recordedAt) ||
      Number(!!b.projection) - Number(!!a.projection) ||
      a.game.start_time.localeCompare(b.game.start_time) ||
      (b.projection?.goal ?? 0) - (a.projection?.goal ?? 0),
  );
}

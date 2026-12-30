import type { SportGame } from "./sport-contract";
import type { Competition } from "./soccer-competitions";
import type { SoccerMatchPage } from "./soccer-match";
import type { CompetitionReport } from "./competition-research";

export function competitionReportKey(league: Competition, game: SportGame) {
  return JSON.stringify([league, game.id, game.provider_id, game.start_time, game.home.provider_id, game.away.provider_id]);
}
export function exactCompetitionReport(report: CompetitionReport | undefined, canonical: string, start: string): report is CompetitionReport {
  return !!report && report.id === canonical && Number.isFinite(Date.parse(start)) && Date.parse(report.start) === Date.parse(start);
}
export function exactCompetitionMatch(match: SoccerMatchPage | null, league: Competition, game: SportGame) {
  return !!match && match.league === league && match.event === game.provider_id &&
    Number.isFinite(Date.parse(game.start_time)) && Date.parse(match.kickoff ?? "") === Date.parse(game.start_time) &&
    match.home.teamId === game.home.provider_id && match.away.teamId === game.away.provider_id;
}

/** Each account change aborts any previous request before starting the next read. */
export function createCompetitionReportReadGate() {
  let active: AbortController | undefined;
  let alive = true;
  return {
    begin() {
      active?.abort();
      const request = new AbortController();
      active = request;
      if (!alive) request.abort();
      return { request, current: () => alive && active === request && !request.signal.aborted };
    },
    invalidate() { active?.abort(); active = undefined; },
    stop() { alive = false; active?.abort(); active = undefined; },
  };
}

/** A normal same-selection refresh keeps ready data; account transitions explicitly clear it
 * before scheduling the fresh read. Never retain data from a different fixture/team key. */
export function refreshingCompetitionReportStatus<T extends {key:string; state:string}>(previous:T, key:string): T | {key:string;state:"loading"} {
  return previous.key === key && previous.state === "ready" ? previous : {key,state:"loading"};
}

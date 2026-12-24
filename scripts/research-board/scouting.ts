import {
  playerName,
  teamCode,
} from "../../supabase/functions/result-sync/grade";
import { legHistory } from "../../supabase/functions/result-sync/history";
import { NFL_ABBR } from "../../src/lib/nfl-weekly-cards";
import type { BoardLeg } from "./select";
import {
  weatherRisk,
  weatherText,
  type WeatherRead,
} from "../../src/lib/nfl-weather";

type Row = Record<string, string>;
export type Injury = {
  game_id: string;
  kind: string;
  source: string;
  observed_at: string | null;
  recorded_at: string;
  payload: {
    player?: string;
    team?: string;
    position?: string;
    status?: string;
  } | null;
};
type Defense = {
  rank: number;
  of: number;
  games: number;
  allowed: number;
  tier: number;
};
const number = (s: string | undefined) =>
  s?.trim() && Number.isFinite(Number(s)) ? Number(s) : null;
const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
const rounded = (n: number) => Math.round(n * 10) / 10;
export function scoutFactory(
  rows: Row[],
  injuries: Injury[],
  weather: Map<string, WeatherRead>,
  now: number,
) {
  const cache = new Map<string, Map<string, Defense>>();
  function defenses(
    season: number,
    week: number,
    group: string,
    metric: string,
  ) {
    const key = [season, week, group, metric].join("|");
    if (cache.has(key)) return cache.get(key)!;
    // Rank only on weeks strictly before the evaluated game. No future-season rankings in
    // comparable historical games. Use actual position-group totals, not named CB assignments.
    const games = new Map<string, Map<number, number>>();
    for (const r of rows) {
      if (
        r.season_type !== "REG" ||
        Number(r.season) !== season ||
        !(Number(r.week) < week) ||
        r.position_group !== group
      )
        continue;
      const v = number(r[metric]),
        opp = teamCode(r.opponent_team || ""),
        w = Number(r.week);
      if (v === null || !opp || !Number.isInteger(w) || w < 1) continue;
      const by = games.get(opp) || new Map<number, number>();
      by.set(w, (by.get(w) || 0) + v);
      games.set(opp, by);
    }
    const valid = [...games]
      .filter(([, g]) => g.size >= 3)
      .map(([team, g]) => ({
        team,
        games: g.size,
        allowed: mean([...g.values()]),
      }));
    const ranked = new Map<string, Defense>();
    if (valid.length >= 24)
      for (const x of valid) {
        const rank = valid.filter((y) => y.allowed < x.allowed).length + 1;
        ranked.set(x.team, {
          rank,
          of: valid.length,
          games: x.games,
          allowed: rounded(x.allowed),
          tier: Math.min(3, Math.floor(((rank - 1) * 4) / valid.length)),
        });
      }
    cache.set(key, ranked);
    return ranked;
  }
  return (l: BoardLeg) => {
    const g = l.game;
    const h = legHistory(
      rows,
      {
        leg_key: "",
        game_id: g.id,
        player: l.player,
        team: "",
        period: "full_game",
        metric: l.metric,
        operator: "gte",
        threshold: l.threshold,
        market: l.market,
      },
      g,
      10,
    );
    const ownRows =
      typeof h === "string"
        ? []
        : rows
            .filter(
              (r) =>
                r.player_id === h.player_id &&
                r.season_type === "REG" &&
                (Number(r.season) < g.season ||
                  (Number(r.season) === g.season && Number(r.week) < g.week)),
            )
            .sort(
              (a, b) =>
                Number(b.season) - Number(a.season) ||
                Number(b.week) - Number(a.week),
            );
    const latest = ownRows[0],
      group = latest?.position_group;
    const team =
      latest?.season === String(g.season) ? teamCode(latest.team) : null;
    const home = teamCode(g.home_abbreviation),
      away = teamCode(g.away_abbreviation);
    const opponent = team === home ? away : team === away ? home : null;
    const matchup =
      opponent && group
        ? defenses(g.season, g.week, group, l.metric).get(opponent)
        : undefined;
    const comparable =
      typeof h === "string" || !group || !matchup
        ? []
        : h.games.filter((x) => {
            const d = defenses(x.season, x.week, group, l.metric).get(
              teamCode(x.opponent),
            );
            return d?.tier === matchup.tier;
          });
    const volumeKey =
      l.metric === "passing_yards"
        ? "attempts"
        : l.metric === "rushing_yards"
          ? "carries"
          : "targets";
    const activeGames = typeof h === "string" ? [] : h.games.slice(0, 5);
    const previousGames = typeof h === "string" ? [] : h.games.slice(5, 10);
    // Compare only unique, observed opportunities on the same team in this season.
    // Missing weekly values, duplicate rows, trades and cross-season samples are not zeros.
    const window = (games: typeof activeGames) => {
      const seen = new Set<string>();
      return games.flatMap((x) => {
        const key = `${x.season}|${x.week}`;
        if (seen.has(key)) return [];
        seen.add(key);
        const matches = ownRows.filter(
          (r) => Number(r.season) === x.season && Number(r.week) === x.week,
        );
        const r = matches[0];
        if (matches.length !== 1 || x.season !== g.season || !team ||
            teamCode(r.team || "") !== team) return [];
        const n = number(r[volumeKey]);
        return n === null || n < 0 || !Number.isInteger(n) ? [] : [n];
      });
    };
    const volumes = window(activeGames);
    const previousVolumes = window(previousGames);
    const volume = volumes.length === 5 ? rounded(mean(volumes)) : null;
    const previousVolume = previousVolumes.length === 5 ? rounded(mean(previousVolumes)) : null;
    const opportunityChange = volume !== null && previousVolume !== null
      ? rounded(mean(volumes) - mean(previousVolumes)) : null;
    const matched = injuries
      .filter(
        (i) =>
          i.game_id === g.id &&
          i.kind === "injury" &&
          i.payload?.player &&
          playerName(i.payload.player) === playerName(l.player) &&
          i.payload.team &&
          [home, away].includes(
            teamCode(NFL_ABBR[i.payload.team] || i.payload.team),
          ) &&
          Date.parse(i.recorded_at) <= now &&
          Date.parse(i.observed_at || "") <= now,
      )
      .sort(
        (a, b) =>
          Date.parse(b.observed_at!) - Date.parse(a.observed_at!) ||
          Date.parse(b.recorded_at) - Date.parse(a.recorded_at),
      );
    const injury = matched[0];
    const latestStatus = injury?.payload?.status || null;
    const fresh =
      !!injury && now - Date.parse(injury.observed_at!) <= 48 * 3600000;
    // Do not assume absence from an injury feed proves availability. A known unresolved injury is
    // excluded from automated research, including stale adverse reports.
    const hold =
      !!latestStatus &&
      /^(?:Q|O|D|IR|PUP)$|out|questionable|doubtful|injured reserve|inactive|suspend|physically unable/i.test(
        latestStatus,
      );
    const w =
      weather.get(g.id) ||
      ({
        state: "missing",
        note: "No verified kickoff forecast available.",
      } as WeatherRead);
    const risky = weatherRisk(w);
    const comparableCleared = comparable.filter(
      (x) => x.value >= l.threshold,
    ).length;
    const evidenceCount =
      Number(!!matchup) +
      Number(volume !== null) +
      Number(comparable.length >= 3) +
      Number(w.state === "forecast" || w.state === "indoor");
    const notes = [
      matchup
        ? `Opponent ${opponent} (based on last recorded team): ${matchup.allowed} ${l.metric.replaceAll("_", " ")} allowed per game to ${group} (rank ${matchup.rank}/${matchup.of}, 1 = least; ${matchup.games} games).`
        : "Defense comparison unavailable.",
      volume !== null
        ? `Recent opportunity: ${volume} ${volumeKey}/game over 5 appearances; not a usage forecast.`
        : `Recent opportunity sample incomplete (${volumes.length}/5 same-team current-season appearances).`,
      opportunityChange !== null
        ? `Opportunity trend: previous five ${previousVolume} vs recent five ${volume} ${volumeKey}/game (${opportunityChange > 0 ? "+" : ""}${opportunityChange}); descriptive only.`
        : `Opportunity trend unavailable (${previousVolumes.length}/5 prior same-team current-season appearances).`,
      comparable.length >= 3
        ? `Against defenses in the same pregame allowance quartile: ${comparableCleared}/${comparable.length} cleared this target.`
        : `Comparable-defense sample thin (${comparable.length}); no matchup hit-rate claim.`,
      latestStatus
        ? `Availability: ${latestStatus}${fresh ? "" : " (older report)"}.`
        : "Availability not confirmed; absence from injury feed is not clearance.",
      `Weather: ${w.state === "forecast" ? weatherText(w) : w.note}${w.issuedAt ? ` (issued ${w.issuedAt})` : ""}.`,
    ];
    return {
      hold,
      evidenceCount,
      matchup,
      volume,
      opportunity: { metric: volumeKey, recentSample: volumes.length, previousSample: previousVolumes.length, previousAverage: previousVolume, change: opportunityChange },
      comparableSample: comparable.length,
      comparableCleared,
      risky,
      availability: latestStatus,
      availabilityFresh: fresh,
      weather: w.state,
      weatherSource: w.source,
      weatherIssued: w.issuedAt,
      injurySource: injury?.source,
      notes,
      risk: `Game script and role can change; ${risky ? "forecast signals weather exposure; " : ""}final inactives, coverage scheme and actual playing conditions require review. No validated model edge.`,
    };
  };
}
export type Scout = ReturnType<ReturnType<typeof scoutFactory>>;

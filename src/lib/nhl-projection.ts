// NHL skater projection: expected shots on goal and the chance to score, from his season with
// tonight's team. Shots per 60 and shooting % are shrunk toward his position's league rate, ice time
// leans on his last five games, and the opponent's goals against nudges the result.
//
// Walk-forward backtest, Oct 30 to Dec 10 2026 (7,218 skater games, each predicted from earlier
// games only): log loss 0.401 against 0.432 for a flat rate and 0.446 for "how often he has scored".
// On the 5,149 games FanDuel priced, 0.399 against 0.395 for FanDuel's own implied chance. It is close
// to the market, not ahead of it: backing every player it rated above FanDuel lost 17%. Show it as a
// projection beside the price, never as an edge.

export type LeagueRates = { toi: number; shots: number; goals: number };
export type ProjectionInputs = {
  league: Partial<Record<"F" | "D", LeagueRates>>;
  teams: Record<string, { gp: number; ga: number }>;
  games: { game_id: string; away: string; home: string }[];
  skaters: {
    game_id: string;
    athlete_id: string;
    player: string;
    team_id: string;
    position: "F" | "D";
    gp: number;
    toi: number;
    pp_toi: number;
    shots: number;
    goals: number;
    l5_toi: number | null;
  }[];
};
export type Projection = {
  athleteId: string;
  player: string;
  /** Expected shots on goal. */
  shots: number;
  /** Chance to score at least once, 0 to 1. */
  goal: number;
  /** Expected ice time, minutes. */
  toi: number;
  gp: number;
};

/** Minutes of league-rate shooting added to his own before dividing (backtested). */
export const TOI_PRIOR_MIN = 100;
/** League-rate shots added to his own shooting % (backtested). */
export const SHOT_PRIOR = 200;
/** Weight on the last five games' ice time. */
export const RECENT_TOI_WEIGHT = 0.6;
/** Games of league-average defence added to the opponent's goals against. */
export const OPP_PRIOR_GP = 20;
/** Fewer games than this with tonight's team: no projection. */
export const MIN_GP = 3;

/** Same key as the scorer board and faces: letters only, lower case, accents dropped. */
export const playerKey = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");

/**
 * Distinct skaters per game and normalised name, from everyone who has played for either team this
 * season (sample minimum or not). A FanDuel quote carries only a name, so a price can be tied to a
 * card only when exactly one skater in that game has it.
 */
export function rosterCounts(inputs: ProjectionInputs | null | undefined) {
  const ids = new Map<string, Set<string>>();
  for (const s of inputs?.skaters || []) {
    const k = `${s.game_id}:${playerKey(s.player)}`;
    ids.set(k, (ids.get(k) ?? new Set()).add(s.athlete_id));
  }
  return new Map([...ids].map(([k, v]) => [k, v.size]));
}

export function projectSkaters(inputs: ProjectionInputs | null | undefined) {
  const out = new Map<string, Projection>();
  if (!inputs) return out;
  let gp = 0,
    ga = 0;
  for (const t of Object.values(inputs.teams || {})) {
    gp += t.gp;
    ga += t.ga;
  }
  const leagueGa = gp > 0 ? ga / gp : null;
  const opponent = new Map<string, Record<string, string>>();
  for (const g of inputs.games || [])
    opponent.set(g.game_id, { [g.away]: g.home, [g.home]: g.away });
  // FanDuel quotes name the player only. Two skaters in one game whose names normalise alike (both
  // Sebastian Ahos when Carolina meets the Islanders) cannot be told apart, so neither gets a
  // projection rather than one silently taking the other's.
  const seen = new Map<string, number>();
  for (const s of inputs.skaters || []) {
    const k = `${s.game_id}:${playerKey(s.player)}`;
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  for (const s of inputs.skaters || []) {
    if ((seen.get(`${s.game_id}:${playerKey(s.player)}`) ?? 0) > 1) continue;
    const lg = inputs.league?.[s.position];
    if (!lg || lg.toi <= 0 || lg.shots <= 0 || s.gp < MIN_GP || s.toi <= 0)
      continue;
    const per60 = (lg.shots / lg.toi) * 3600;
    const leagueSh = lg.goals / lg.shots;
    const shots60 =
      (s.shots + (per60 * TOI_PRIOR_MIN) / 60) /
      (s.toi / 3600 + TOI_PRIOR_MIN / 60);
    const sh = (s.goals + SHOT_PRIOR * leagueSh) / (s.shots + SHOT_PRIOR);
    const recent = s.l5_toi ?? s.toi / s.gp;
    const toi =
      RECENT_TOI_WEIGHT * recent + (1 - RECENT_TOI_WEIGHT) * (s.toi / s.gp);
    const shots = (shots60 * toi) / 3600;
    let opp = 1;
    const o = opponent.get(s.game_id)?.[s.team_id];
    const t = o ? inputs.teams?.[o] : undefined;
    if (t && leagueGa)
      opp = (t.ga + OPP_PRIOR_GP * leagueGa) / (t.gp + OPP_PRIOR_GP) / leagueGa;
    const goal = 1 - Math.exp(-shots * sh * opp);
    out.set(`${s.game_id}:${playerKey(s.player)}`, {
      athleteId: s.athlete_id,
      player: s.player,
      shots: Math.round(shots * 10) / 10,
      goal,
      toi: Math.round((toi / 60) * 10) / 10,
      gp: s.gp,
    });
  }
  return out;
}

/** Projection for one board row (same game, same player name; none when the name is ambiguous). */
export const projectionFor = (
  map: Map<string, Projection>,
  gameId: string,
  player: string,
) => map.get(`${gameId}:${playerKey(player)}`) ?? null;

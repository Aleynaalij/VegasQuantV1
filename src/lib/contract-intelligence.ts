/**
 * VQ Contract Intelligence: the deterministic calculations behind an incentive card and the radar.
 * Pure functions, no I/O. Every output is filed under one of four headings so the UI can never mix
 * them up (docs/contract-intelligence/README.md §6):
 *   facts        what a cited source or the box score says (threshold, payout, current total)
 *   calculations arithmetic on those facts (percent complete, remaining, needed per game)
 *   projections  statistical estimates, labelled as such (projected finish, resampled share)
 *   context      comparisons (season, last 5, best game, prop line) with no verdict attached
 * Nothing here says or implies that a player will chase, reach or be steered toward a number.
 */

export type League = "nfl" | "nba";
export type Measure = "total" | "per_game" | "percentage" | "award" | "team_outcome";
export type Verification = "unverified" | "single_source" | "corroborated" | "primary_verified" | "contradicted";
export type IncentiveStatus = "active" | "achieved" | "unattainable" | "voided" | "expired";

export type IncentiveSource = {
  url: string;
  publisher: string;
  kind: string;
  publishedAt: string | null;
  stance: "supports" | "contradicts";
};

export type Incentive = {
  id: string;
  league: League;
  player: string;
  team: string;
  season: number;
  category: string;
  measure: Measure;
  /** Null when the threshold was not disclosed: shown as "undisclosed", never estimated. */
  threshold: number | null;
  /** Null when the payout was not disclosed. */
  payoutUsd: number | null;
  conditions: { kind: "team" | "eligibility" | "award" | "other"; text: string }[];
  teamDependent: boolean;
  verification: Verification;
  status: IncentiveStatus;
  lastVerifiedAt: string | null;
  sources: IncentiveSource[];
};

/** One game this season. `value` is the stat; percentage measures also carry made/attempts. */
export type GameLine = { date: string; value: number; made?: number; attempts?: number; opponent?: string };

export type Progress = {
  asOf: string;
  /** Games played this season, oldest first. */
  games: GameLine[];
  gamesRemaining: number;
  /** "out" removes the next game from the projection; "doubtful" and "questionable" scale it. */
  availability?: "available" | "questionable" | "doubtful" | "out";
};

export const VERIFIED: Verification[] = ["corroborated", "primary_verified"];
export const isVerified = (v: Verification) => VERIFIED.includes(v);

/** The stat each category reads, and its unit, for labels. */
export const CATEGORY_LABEL: Record<string, { label: string; unit: string }> = {
  passing_yards: { label: "Passing yards", unit: "yards" },
  passing_tds: { label: "Passing touchdowns", unit: "TDs" },
  receiving_yards: { label: "Receiving yards", unit: "yards" },
  receiving_tds: { label: "Receiving touchdowns", unit: "TDs" },
  receptions: { label: "Receptions", unit: "catches" },
  rushing_yards: { label: "Rushing yards", unit: "yards" },
  rushing_tds: { label: "Rushing touchdowns", unit: "TDs" },
  scrimmage_yards: { label: "Scrimmage yards", unit: "yards" },
  total_tds: { label: "Total touchdowns", unit: "TDs" },
  sacks: { label: "Sacks", unit: "sacks" },
  interceptions: { label: "Interceptions", unit: "INTs" },
  tackles: { label: "Tackles", unit: "tackles" },
  snap_pct: { label: "Snap share", unit: "%" },
  games_played: { label: "Games played", unit: "games" },
  games_started: { label: "Games started", unit: "starts" },
  points: { label: "Points", unit: "points" },
  rebounds: { label: "Rebounds", unit: "rebounds" },
  assists: { label: "Assists", unit: "assists" },
  minutes: { label: "Minutes", unit: "minutes" },
  threes_made: { label: "Threes made", unit: "threes" },
  fg_pct: { label: "Field-goal %", unit: "%" },
  three_pct: { label: "Three-point %", unit: "%" },
  ft_pct: { label: "Free-throw %", unit: "%" },
  points_per_game: { label: "Points per game", unit: "PPG" },
  rebounds_per_game: { label: "Rebounds per game", unit: "RPG" },
  assists_per_game: { label: "Assists per game", unit: "APG" },
};
/**
 * A stat key's display label. Tolerates a missing key (an incentive row without a stat crashed the
 * NFL tracker on Dec 24: "undefined is not an object (evaluating 'e.replace')").
 */
export const categoryLabel = (c: string | null | undefined) =>
  (c ? CATEGORY_LABEL[c] : undefined) ?? {
    label: c ? c.replace(/_/g, " ").replace(/^./, (m) => m.toUpperCase()) : "Incentive",
    unit: "",
  };

const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : null);

/** The season's current figure for a measure: a total, an average, or a rate in percent. */
export function currentValue(measure: Measure, games: GameLine[]): number | null {
  if (measure === "total") return sum(games.map((g) => g.value));
  if (measure === "per_game") return mean(games.map((g) => g.value));
  if (measure === "percentage") {
    const made = sum(games.map((g) => g.made ?? 0));
    const att = sum(games.map((g) => g.attempts ?? 0));
    return att > 0 ? (100 * made) / att : null;
  }
  return null;
}

export type Attainability =
  | "achieved"
  | "no_longer_attainable"
  | "beyond_season_best"
  | "above_season_average"
  | "within_season_average"
  | "not_statistical"
  | "undisclosed";

export type Analysis = {
  facts: {
    threshold: number | null;
    payoutUsd: number | null;
    current: number | null;
    gamesPlayed: number;
    gamesRemaining: number;
    verification: Verification;
    sources: IncentiveSource[];
  };
  calculations: {
    percentComplete: number | null;
    /** Total: units still needed. Average / rate: points of average still needed. */
    remaining: number | null;
    /** What each remaining game has to average to finish exactly at the threshold. */
    requiredPerGame: number | null;
    attainability: Attainability;
    /** Assumptions the calculation rests on, in plain words. */
    assumptions: string[];
  };
  projections: {
    projectedFinish: number | null;
    /** Share of resampled finishes (his own games this season, drawn with replacement) that clear it. */
    resampledShare: number | null;
    method: string;
  };
  context: {
    seasonAverage: number | null;
    lastFiveAverage: number | null;
    bestGame: number | null;
    gamesAtOrAboveRequired: number | null;
    propLine: number | null;
    /** A comparison only: "remaining is above / at or below the line". Never an edge. */
    propLineNote: string | null;
  };
};

/** Deterministic PRNG so the resampled share is reproducible (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seedOf = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

const AVAILABILITY_SHARE = { available: 1, questionable: 0.75, doubtful: 0.25, out: 0 } as const;

export function analyzeIncentive(inc: Incentive, progress: Progress, opts: { propLine?: number | null; draws?: number } = {}): Analysis {
  const games = progress.games;
  const values = games.map((g) => g.value);
  const gp = games.length;
  const left = Math.max(0, Math.floor(progress.gamesRemaining));
  const current = currentValue(inc.measure, games);
  const t = inc.threshold;
  const seasonAverage = mean(values);
  const lastFiveAverage = mean(values.slice(-5));
  const bestGame = values.length ? Math.max(...values) : null;
  const assumptions: string[] = [];

  let percentComplete: number | null = null;
  let remaining: number | null = null;
  let requiredPerGame: number | null = null;
  let attainability: Attainability | undefined;

  if (inc.measure === "award" || inc.measure === "team_outcome") {
    attainability = "not_statistical";
  } else if (t == null || current == null) {
    attainability = "undisclosed";
  } else if (inc.measure === "total") {
    percentComplete = t > 0 ? Math.min(100, (100 * current) / t) : 100;
    remaining = Math.max(0, t - current);
    requiredPerGame = remaining === 0 ? 0 : left > 0 ? remaining / left : null;
    assumptions.push(`He plays all ${left} remaining game${left === 1 ? "" : "s"}.`);
  } else if (inc.measure === "per_game") {
    percentComplete = t > 0 ? Math.min(100, (100 * current) / t) : 100;
    remaining = Math.max(0, t - current);
    // Average over the remaining games that lifts the season average to t (all games counted).
    requiredPerGame = left > 0 ? (t * (gp + left) - sum(values)) / left : null;
    assumptions.push(`He plays all ${left} remaining games and the season average counts every game played.`);
  } else {
    // A rate: the needed rate on remaining volume assumes his season volume per game continues.
    percentComplete = t > 0 ? Math.min(100, (100 * current) / t) : 100;
    remaining = Math.max(0, t - current);
    const made = sum(games.map((g) => g.made ?? 0));
    const att = sum(games.map((g) => g.attempts ?? 0));
    const perGameAtt = gp ? att / gp : 0;
    const futureAtt = perGameAtt * left;
    requiredPerGame = futureAtt > 0 ? (100 * ((t / 100) * (att + futureAtt) - made)) / futureAtt : null;
    assumptions.push(`His season volume (${round(perGameAtt)} attempts a game) continues for ${left} games.`);
  }

  if (attainability === undefined) {
    const cur = current!;
    const met = cur >= t!;
    if (met && (inc.measure === "total" || left === 0)) attainability = "achieved";
    else if (left === 0 || requiredPerGame == null) attainability = "no_longer_attainable";
    else if (inc.measure === "percentage")
      attainability =
        requiredPerGame > 100 ? "no_longer_attainable" : requiredPerGame > cur ? "above_season_average" : "within_season_average";
    else if (bestGame != null && requiredPerGame > bestGame) attainability = "beyond_season_best";
    else if (seasonAverage != null && requiredPerGame > seasonAverage) attainability = "above_season_average";
    else attainability = "within_season_average";
  }

  // Projection: season pace times the games he is expected to be available for. Labelled, simple.
  const share = AVAILABILITY_SHARE[progress.availability ?? "available"];
  const expectedGames = left === 0 ? 0 : share + Math.max(0, left - 1);
  let projectedFinish: number | null = null;
  let resampledShare: number | null = null;
  if (inc.measure === "total" && current != null && seasonAverage != null) {
    projectedFinish = current + seasonAverage * expectedGames;
    if (t != null && values.length >= 3 && left > 0 && current < t) {
      const draws = opts.draws ?? 10000;
      const r = rng(seedOf(`${inc.id}|${progress.asOf}`));
      let hits = 0;
      for (let d = 0; d < draws; d++) {
        let total = current;
        for (let g = 0; g < left; g++) {
          if (g === 0 && r() >= share) continue;
          total += values[Math.floor(r() * values.length)];
        }
        if (total >= t) hits++;
      }
      resampledShare = hits / draws;
    } else if (t != null && current >= t) resampledShare = 1;
  } else if (inc.measure === "per_game" && seasonAverage != null) {
    projectedFinish = seasonAverage;
  } else if (inc.measure === "percentage" && current != null) {
    projectedFinish = current;
  }

  const req = requiredPerGame;
  const gamesAtOrAboveRequired =
    req != null && inc.measure !== "percentage" && req > 0 ? values.filter((v) => v >= req).length : null;
  const propLine = opts.propLine ?? null;
  const propLineNote =
    propLine != null && remaining != null && inc.measure === "total" && left > 0
      ? remaining > propLine
        ? `The ${round(remaining, 1)} he needs is above the ${propLine} line.`
        : `The ${round(remaining, 1)} he needs is at or below the ${propLine} line.`
      : null;

  return {
    facts: {
      threshold: t,
      payoutUsd: inc.payoutUsd,
      // One decimal for every measure: half sacks are real (Codex, #339).
      current: current == null ? null : round(current, 1),
      gamesPlayed: gp,
      gamesRemaining: left,
      verification: inc.verification,
      sources: inc.sources,
    },
    calculations: {
      percentComplete: percentComplete == null ? null : round(percentComplete, 1),
      remaining: remaining == null ? null : round(remaining, 1),
      requiredPerGame: requiredPerGame == null ? null : round(Math.max(0, requiredPerGame), 1),
      attainability,
      assumptions,
    },
    projections: {
      projectedFinish: projectedFinish == null ? null : round(projectedFinish, 1),
      resampledShare: resampledShare == null ? null : round(resampledShare, 3),
      method:
        inc.measure === "total"
          ? "Season average per game times the games he is expected to be available for; the share resamples his own games this season. Not a forecast of intent."
          : "Season figure to date; averages and rates are not resampled.",
    },
    context: {
      seasonAverage: seasonAverage == null ? null : round(seasonAverage, 1),
      lastFiveAverage: lastFiveAverage == null ? null : round(lastFiveAverage, 1),
      bestGame,
      gamesAtOrAboveRequired,
      propLine,
      propLineNote,
    },
  };
}

/** Radar classes, in priority order. Each has one written rule, shown to readers. */
export const RADAR_RULES = {
  verification_pending: "Fewer than two independent publishers or no primary source support it, or a source contradicts it.",
  incentive_achieved: "The season figure has reached the threshold.",
  no_longer_attainable: "No games remain, or reaching it would take a rate above 100% or an average no remaining schedule can produce.",
  eligibility_dependent: "It pays on an award or team result, not on a statistic we can count.",
  within_single_game_range:
    "A season total with no more left than his best single game this season, or an average or rate with one game left that his best game would cover.",
  multiple_games_required: "Anything else still open: it takes more than one game at his best.",
} as const;
export type RadarClass = keyof typeof RADAR_RULES;

export const RADAR_FLAG_RULES = {
  milestone_approaching: "85% or more of the threshold is complete.",
  multiple_incentives_active: "He has two or more active, verified incentives this season.",
  team_dependent: "The payout also depends on a team result.",
  beyond_season_best: "Each remaining game would have to beat his best game this season.",
  stale_verification: "Its sources were last verified more than 14 days ago.",
} as const;
export type RadarFlag = keyof typeof RADAR_FLAG_RULES;

export const APPROACHING_PCT = 85;
export const STALE_DAYS = 14;

export function classify(inc: Incentive, a: Analysis, now: Date, activeForPlayer = 1): { cls: RadarClass; flags: RadarFlag[] } {
  const flags: RadarFlag[] = [];
  if (a.calculations.percentComplete != null && a.calculations.percentComplete >= APPROACHING_PCT && a.calculations.attainability !== "achieved")
    flags.push("milestone_approaching");
  if (activeForPlayer >= 2) flags.push("multiple_incentives_active");
  if (inc.teamDependent || inc.conditions.some((c) => c.kind === "team")) flags.push("team_dependent");
  if (a.calculations.attainability === "beyond_season_best") flags.push("beyond_season_best");
  if (!inc.lastVerifiedAt || now.getTime() - Date.parse(inc.lastVerifiedAt) > STALE_DAYS * 86400000) flags.push("stale_verification");

  let cls: RadarClass;
  if (!isVerified(inc.verification)) cls = "verification_pending";
  else if (a.calculations.attainability === "achieved" || inc.status === "achieved") cls = "incentive_achieved";
  else if (a.calculations.attainability === "no_longer_attainable" || inc.status === "unattainable") cls = "no_longer_attainable";
  else if (a.calculations.attainability === "not_statistical" || a.calculations.attainability === "undisclosed") cls = "eligibility_dependent";
  else if (inc.measure === "total" && a.calculations.remaining != null && a.context.bestGame != null && a.calculations.remaining <= a.context.bestGame)
    cls = "within_single_game_range";
  else if (
    inc.measure !== "total" &&
    a.facts.gamesRemaining === 1 &&
    a.calculations.requiredPerGame != null &&
    (inc.measure === "percentage" ? a.calculations.requiredPerGame <= 100 : a.context.bestGame != null && a.calculations.requiredPerGame <= a.context.bestGame)
  )
    cls = "within_single_game_range";
  else cls = "multiple_games_required";
  return { cls, flags };
}

export type RadarEntry = { incentive: Incentive; analysis: Analysis; cls: RadarClass; flags: RadarFlag[] };

/**
 * The radar: voided and expired incentives drop out; the rest are classified and ordered by class,
 * then by percent complete. `audience: "member"` keeps verified rows only (pending ones are for
 * the admin review queue).
 */
export function buildRadar(
  rows: { incentive: Incentive; progress: Progress; propLine?: number | null }[],
  now: Date,
  audience: "admin" | "member" = "admin",
): RadarEntry[] {
  const live = rows.filter((r) => r.incentive.status !== "voided" && r.incentive.status !== "expired");
  const activeBy = new Map<string, number>();
  for (const r of live)
    if (isVerified(r.incentive.verification) && r.incentive.status === "active")
      activeBy.set(`${r.incentive.league}|${r.incentive.player}`, (activeBy.get(`${r.incentive.league}|${r.incentive.player}`) ?? 0) + 1);
  const order = Object.keys(RADAR_RULES) as RadarClass[];
  const priority: RadarClass[] = ["within_single_game_range", "multiple_games_required", "eligibility_dependent", "incentive_achieved", "verification_pending", "no_longer_attainable"];
  return live
    .filter((r) => audience === "admin" || isVerified(r.incentive.verification))
    .map((r) => {
      const analysis = analyzeIncentive(r.incentive, r.progress, { propLine: r.propLine });
      const { cls, flags } = classify(r.incentive, analysis, now, activeBy.get(`${r.incentive.league}|${r.incentive.player}`) ?? 0);
      return { incentive: r.incentive, analysis, cls, flags };
    })
    .sort(
      (a, b) =>
        priority.indexOf(a.cls) - priority.indexOf(b.cls) ||
        (b.analysis.calculations.percentComplete ?? -1) - (a.analysis.calculations.percentComplete ?? -1) ||
        order.indexOf(a.cls) - order.indexOf(b.cls),
    );
}

/** The line every card and report carries. */
export const CONTRACT_DISCLAIMER =
  "Contract terms come from public reporting and are cited. A financial incentive is context, not evidence of how a player, coach or team will act, and not a betting edge.";

/**
 * Historical validation for Contract Intelligence: do players near a publicly documented incentive
 * threshold produce or get used differently than comparable players who are not? Pure and seeded.
 *
 * Design (docs/contract-intelligence/README.md §7):
 *  - Point-in-time only. At each game we use the stats before it, and an incentive counts only if its
 *    source was published before that game (no look-ahead).
 *  - "Near" means the remaining amount is at most `nearGames` games at his season pace so far.
 *  - Controls: players in the same season without a known incentive in the stat are given a
 *    pseudo-threshold at the same distance from their own pace on the same week, so late-season
 *    effects (weather, tanking, rest) hit both groups alike.
 *  - Estimate: difference in differences. Each player's games in the window are compared with his
 *    own earlier average, opponent-adjusted when a factor is given; treated minus control.
 *  - Uncertainty: a cluster bootstrap over players (each player's games stay together).
 * Output carries the sample sizes and an explicit verdict of "no measurable difference" whenever
 * the interval covers zero.
 */

export type BtGame = {
  /** Game number in the season, 1-based. */
  week: number;
  date: string;
  value: number;
  /** Opponent's allowed level relative to league average (1 = average). Optional. */
  opponentFactor?: number;
};

export type BtPlayer = {
  id: string;
  season: number;
  games: BtGame[];
  /** Null for a control player. */
  incentive: { threshold: number; sourcePublishedAt: string } | null;
};

export type BtOptions = { nearGames?: number; minBaselineGames?: number; draws?: number; seed?: number };

type Window = { baseline: number; window: number[] };

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const adj = (g: BtGame) => g.value / (g.opponentFactor && g.opponentFactor > 0 ? g.opponentFactor : 1);

/** The games a treated player played while near his threshold, judged before each game. */
export function treatedWindow(p: BtPlayer, nearGames = 2, minBaselineGames = 4): (Window & { startWeek: number }) | null {
  if (!p.incentive) return null;
  const { threshold, sourcePublishedAt } = p.incentive;
  const known = Date.parse(sourcePublishedAt);
  let total = 0;
  const before: BtGame[] = [];
  for (const g of p.games) {
    const pace = before.length ? total / before.length : 0;
    const remaining = threshold - total;
    const near = before.length >= minBaselineGames && remaining > 0 && remaining <= nearGames * pace;
    if (near && Date.parse(g.date) > known) {
      const window = p.games.filter((x) => x.week >= g.week && total + sumUntil(p.games, g.week, x.week) < threshold);
      return { baseline: avg(before.map(adj)), window: window.map(adj), startWeek: g.week };
    }
    total += g.value;
    before.push(g);
  }
  return null;
}
/** Sum of values from week `from` up to (not including) week `to`. */
function sumUntil(games: BtGame[], from: number, to: number) {
  return games.filter((x) => x.week >= from && x.week < to).reduce((a, b) => a + b.value, 0);
}

/** A control player's window: the same number of games from the same week, against his own pace. */
export function controlWindow(p: BtPlayer, startWeek: number, length: number, minBaselineGames = 4): Window | null {
  const before = p.games.filter((g) => g.week < startWeek);
  const window = p.games.filter((g) => g.week >= startWeek).slice(0, length);
  if (before.length < minBaselineGames || !window.length) return null;
  return { baseline: avg(before.map(adj)), window: window.map(adj) };
}

export type BtResult = {
  treatedPlayers: number;
  controlPlayers: number;
  treatedGames: number;
  controlGames: number;
  /** Treated change minus control change, per game, in stat units. */
  effect: number | null;
  ci95: [number, number] | null;
  /** The naive estimate with no control group, for comparison. */
  naiveTreatedChange: number | null;
  verdict: "insufficient_sample" | "no_measurable_difference" | "higher_near_threshold" | "lower_near_threshold";
  excludedForLookAhead: number;
};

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

export function runBacktest(players: BtPlayer[], opts: BtOptions = {}): BtResult {
  const nearGames = opts.nearGames ?? 2;
  const minBase = opts.minBaselineGames ?? 4;
  const treated: { change: number; games: number; startWeek: number; length: number; season: number }[] = [];
  let excludedForLookAhead = 0;
  for (const p of players.filter((x) => x.incentive)) {
    const w = treatedWindow(p, nearGames, minBase);
    if (!w) {
      // Would it have qualified if we ignored when the incentive became public? Then it was look-ahead.
      const leak = treatedWindow({ ...p, incentive: { ...p.incentive!, sourcePublishedAt: "1900-01-01" } }, nearGames, minBase);
      if (leak) excludedForLookAhead++;
      continue;
    }
    if (!w.window.length) continue;
    treated.push({ change: avg(w.window) - w.baseline, games: w.window.length, startWeek: w.startWeek, length: w.window.length, season: p.season });
  }
  const controls = players.filter((x) => !x.incentive);
  // Each treated player is matched with every control in his season, on his week and window length.
  const pairs = treated.map((t) => {
    const cs = controls
      .filter((c) => c.season === t.season)
      .map((c) => controlWindow(c, t.startWeek, t.length, minBase))
      .filter((w): w is Window => !!w)
      .map((w) => avg(w.window) - w.baseline);
    return { t, controlChange: cs.length ? avg(cs) : null, controlGames: cs.length * t.length, nControls: cs.length };
  }).filter((p) => p.controlChange != null) as { t: (typeof treated)[number]; controlChange: number; controlGames: number; nControls: number }[];

  const usedControls = new Set<string>();
  for (const t of treated)
    for (const c of controls)
      if (c.season === t.season && controlWindow(c, t.startWeek, t.length, minBase)) usedControls.add(c.id);

  const base = {
    treatedPlayers: pairs.length,
    controlPlayers: usedControls.size,
    treatedGames: pairs.reduce((a, p) => a + p.t.games, 0),
    controlGames: pairs.reduce((a, p) => a + p.controlGames, 0),
    naiveTreatedChange: treated.length ? round(avg(treated.map((t) => t.change))) : null,
    excludedForLookAhead,
  };
  if (pairs.length < 5) return { ...base, effect: null, ci95: null, verdict: "insufficient_sample" };

  const diffs = pairs.map((p) => p.t.change - p.controlChange);
  const effect = avg(diffs);
  const r = rng(opts.seed ?? 20261203);
  const draws = opts.draws ?? 2000;
  const boots: number[] = [];
  for (let d = 0; d < draws; d++) {
    let s = 0;
    for (let i = 0; i < diffs.length; i++) s += diffs[Math.floor(r() * diffs.length)];
    boots.push(s / diffs.length);
  }
  boots.sort((a, b) => a - b);
  const ci95: [number, number] = [round(boots[Math.floor(0.025 * draws)]), round(boots[Math.ceil(0.975 * draws) - 1])];
  const verdict = ci95[0] > 0 ? "higher_near_threshold" : ci95[1] < 0 ? "lower_near_threshold" : "no_measurable_difference";
  return { ...base, effect: round(effect), ci95, verdict };
}

const round = (n: number) => Math.round(n * 100) / 100;

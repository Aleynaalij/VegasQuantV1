/**
 * Historical validation for Contract Intelligence: do players near a publicly documented incentive
 * threshold produce or get used differently than comparable players who are not? Pure and seeded.
 *
 * Design (docs/contract-intelligence/README.md §7):
 *  - Point-in-time only. At each game we use the stats before it, and an incentive counts only if its
 *    source was published before that game (no look-ahead).
 *  - "Near" means the remaining amount is at most `nearGames` games at his season pace so far.
 *  - Both groups are observed over the same fixed horizon of weeks from that point, whatever happens
 *    in it, so the window length never depends on the outcome being measured.
 *  - Controls: players in the same season without a known incentive in the stat are given a
 *    pseudo-threshold at the same distance from their own pace on the same week, so late-season
 *    effects (weather, tanking, rest) hit both groups alike.
 *  - Estimate: difference in differences. Each player's games in the window are compared with his
 *    own earlier average, opponent-adjusted when a factor is given; treated minus control.
 *  - Uncertainty: a cluster bootstrap over players in both groups (each player's games stay together),
 *    recomputing the matched control means on every draw.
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

export type BtOptions = {
  nearGames?: number;
  minBaselineGames?: number;
  /** Weeks observed from the first near game, for treated and controls alike. Defaults to nearGames. */
  horizonWeeks?: number;
  draws?: number;
  seed?: number;
};

type Window = { baseline: number; window: number[] };

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const adj = (g: BtGame) => g.value / (g.opponentFactor && g.opponentFactor > 0 ? g.opponentFactor : 1);

/**
 * A treated player's window: the fixed `horizonWeeks` from the first game he went into near his
 * threshold (judged before that game). The window does not stop when he crosses the threshold:
 * stopping on the outcome would end it early after big games and extend it after small ones, a
 * selection artifact that controls cannot match (Codex review, #339). Both groups use the same
 * outcome-independent horizon instead.
 */
export function treatedWindow(
  p: BtPlayer,
  nearGames = 2,
  minBaselineGames = 4,
  horizonWeeks = nearGames,
): (Window & { startWeek: number; endWeek: number }) | null {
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
      const endWeek = g.week + Math.max(1, Math.round(horizonWeeks)) - 1;
      const window = p.games.filter((x) => x.week >= g.week && x.week <= endWeek);
      return { baseline: avg(before.map(adj)), window: window.map(adj), startWeek: g.week, endWeek };
    }
    total += g.value;
    before.push(g);
  }
  return null;
}

/**
 * A control player's window: his games in the same weeks as the treated window, against his own
 * pace. Missed games are not filled from later weeks, which would compare different parts of the
 * season (Codex review, #339).
 */
export function controlWindow(p: BtPlayer, startWeek: number, endWeek: number, minBaselineGames = 4): Window | null {
  const before = p.games.filter((g) => g.week < startWeek);
  const window = p.games.filter((g) => g.week >= startWeek && g.week <= endWeek);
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
  const horizon = opts.horizonWeeks ?? nearGames;
  const treated: { change: number; games: number; startWeek: number; endWeek: number; length: number; season: number }[] = [];
  let excludedForLookAhead = 0;
  for (const p of players.filter((x) => x.incentive)) {
    const w = treatedWindow(p, nearGames, minBase, horizon);
    if (!w) {
      // Would it have qualified if we ignored when the incentive became public? Then it was look-ahead.
      const leak = treatedWindow({ ...p, incentive: { ...p.incentive!, sourcePublishedAt: "1900-01-01" } }, nearGames, minBase, horizon);
      if (leak) excludedForLookAhead++;
      continue;
    }
    if (!w.window.length) continue;
    treated.push({ change: avg(w.window) - w.baseline, games: w.window.length, startWeek: w.startWeek, endWeek: w.endWeek, length: w.window.length, season: p.season });
  }
  const controls = players.filter((x) => !x.incentive);
  // Each treated player is matched with every control in his season, on his week and window length.
  // Each control's change is kept by control index so the bootstrap can resample controls too.
  const pairs = treated
    .map((t) => {
      const changes = new Map<number, number>();
      const weeks: string[] = [];
      controls.forEach((c, ci) => {
        if (c.season !== t.season) return;
        const w = controlWindow(c, t.startWeek, t.endWeek, minBase);
        if (!w) return;
        changes.set(ci, avg(w.window) - w.baseline);
        for (const g of c.games) if (g.week >= t.startWeek && g.week <= t.endWeek) weeks.push(`${ci}|${g.week}`);
      });
      return { t, changes, weeks };
    })
    .filter((p) => p.changes.size > 0);
  const usedControls = new Set<number>();
  for (const p of pairs) for (const ci of p.changes.keys()) usedControls.add(ci);
  // Distinct control games actually observed, not the treated window length times controls (Codex, #339).
  const controlGameSet = new Set(pairs.flatMap((p) => p.weeks));

  const base = {
    treatedPlayers: pairs.length,
    controlPlayers: usedControls.size,
    treatedGames: pairs.reduce((a, p) => a + p.t.games, 0),
    controlGames: controlGameSet.size,
    naiveTreatedChange: treated.length ? round(avg(treated.map((t) => t.change))) : null,
    excludedForLookAhead,
  };
  if (pairs.length < 5 || usedControls.size < 2) return { ...base, effect: null, ci95: null, verdict: "insufficient_sample" };

  /** Treated change minus the mean change of the (possibly resampled, with repeats) matched controls. */
  const estimate = (treatedIdx: number[], controlIdx: number[]) => {
    let s = 0,
      n = 0;
    for (const i of treatedIdx) {
      const p = pairs[i];
      let cs = 0,
        cn = 0;
      for (const ci of controlIdx) {
        const ch = p.changes.get(ci);
        if (ch !== undefined) {
          cs += ch;
          cn++;
        }
      }
      if (!cn) continue;
      s += p.t.change - cs / cn;
      n++;
    }
    return n ? s / n : null;
  };
  const allTreated = pairs.map((_, i) => i);
  const allControls = [...usedControls];
  const effect = estimate(allTreated, allControls)!;
  // Cluster bootstrap over players in both groups independently, recomputing the matched control
  // means on each draw, so shared controls' sampling noise is in the interval (Codex review, #339).
  const r = rng(opts.seed ?? 20261203);
  const draws = opts.draws ?? 2000;
  const boots: number[] = [];
  for (let d = 0; d < draws; d++) {
    const ti = allTreated.map(() => allTreated[Math.floor(r() * allTreated.length)]);
    const ci = allControls.map(() => allControls[Math.floor(r() * allControls.length)]);
    const e = estimate(ti, ci);
    if (e != null) boots.push(e);
  }
  boots.sort((a, b) => a - b);
  const ci95: [number, number] = [round(boots[Math.floor(0.025 * boots.length)]), round(boots[Math.ceil(0.975 * boots.length) - 1])];
  const verdict = ci95[0] > 0 ? "higher_near_threshold" : ci95[1] < 0 ? "lower_near_threshold" : "no_measurable_difference";
  return { ...base, effect: round(effect), ci95, verdict };
}

const round = (n: number) => Math.round(n * 100) / 100;

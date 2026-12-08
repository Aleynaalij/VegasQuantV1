/**
 * Premier League goals model for the private over/under paper-trading log (Mike, Dec 8).
 *
 * Port of the backtested model: Poisson team ratings (attack, defence, home edge) fitted with time
 * decay on the last three years. Each side's "attack output" in a match is a blend of its goals and
 * a shot proxy (shots on target and other shots, priced in goals from the same window). Matches
 * with a red card count half. Missing regular starters shift both teams' expected goals. The
 * scoreline grid gets the Dixon-Coles low-score correction.
 *
 * Backtest (900 matches, 2024-25 onward, settings chosen on 2023-24 only): over/under 2.5 log loss
 * 0.6812 against the closing market's 0.6820. Not an edge: this log exists to test it on live prices.
 * Nothing here is shown to members.
 */
export const MODEL_VERSION = "epl-ou-v1";
export const PARAMS = {
  xi: 0.002, // time decay per day
  ridge: 0.3, // shrinks thin-history teams toward league average
  goalWeight: 0.3, // attack output = 0.3 goals + 0.7 shot proxy
  redWeight: 0.5, // matches with a red card count half
  rho: -0.06, // Dixon-Coles low-score correction
  windowDays: 3 * 365,
  missCentre: 3, // a typical XI has about three changes from a team's regulars
  edge: 0.05, // a call is logged as a pick when expected return at the reference price is >= 5%
} as const;

export type ModelMatch = {
  kickoff: number; // epoch ms
  home: string;
  away: string;
  hg: number;
  ag: number;
  /** Shot counts; null when the feed recorded none (gap): that match falls back to goals. */
  hs: number | null;
  as: number | null;
  hst: number | null;
  ast: number | null;
  red: boolean;
  homeXI: string[];
  awayXI: string[];
};

/**
 * How many of a team's 11 most-used starters (over its last 10 league matches, at least 5 needed)
 * are not in this XI. Ties keep first-seen order, oldest match first and ids sorted, exactly as the
 * backtest counted them. Null when history is too thin or the XI is unknown.
 */
export function missingRegulars(history: ModelMatch[], team: string, before: number, xi: string[] | null) {
  if (!xi || xi.length !== 11) return null;
  const prev = history
    .filter((m) => m.kickoff < before && (m.home === team || m.away === team))
    .sort((a, b) => a.kickoff - b.kickoff)
    .map((m) => [...(m.home === team ? m.homeXI : m.awayXI)].sort())
    .filter((x) => x.length === 11) // matches with no recorded XI are skipped, as in the backtest
    .slice(-10);
  if (prev.length < 5) return null;
  const count = new Map<string, number>();
  for (const x of prev) for (const p of x) count.set(p, (count.get(p) ?? 0) + 1);
  const regulars = [...count.entries()]
    .map(([p, c], i) => ({ p, c, i }))
    .sort((a, b) => b.c - a.c || a.i - b.i)
    .slice(0, 11)
    .map((r) => r.p);
  const set = new Set(xi);
  return regulars.filter((p) => !set.has(p)).length;
}

/** Limited-memory BFGS with backtracking (the objective is smooth and convex). */
export function lbfgs(
  f: (x: Float64Array) => { value: number; grad: Float64Array },
  x0: Float64Array,
  { maxIter = 3000, tol = 1e-12, m = 10 } = {},
) {
  let x = Float64Array.from(x0);
  let { value, grad } = f(x);
  const S: Float64Array[] = [],
    Y: Float64Array[] = [];
  const dot = (a: Float64Array, b: Float64Array) => {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  };
  for (let it = 0; it < maxIter; it++) {
    // Two-loop recursion: direction = -H * grad.
    const q = Float64Array.from(grad);
    const alpha: number[] = [];
    for (let k = S.length - 1; k >= 0; k--) {
      const a = dot(S[k], q) / dot(Y[k], S[k]);
      alpha[k] = a;
      for (let i = 0; i < q.length; i++) q[i] -= a * Y[k][i];
    }
    const gamma = S.length ? dot(S[S.length - 1], Y[Y.length - 1]) / dot(Y[Y.length - 1], Y[Y.length - 1]) : 1e-3;
    for (let i = 0; i < q.length; i++) q[i] *= gamma;
    for (let k = 0; k < S.length; k++) {
      const b = dot(Y[k], q) / dot(Y[k], S[k]);
      for (let i = 0; i < q.length; i++) q[i] += S[k][i] * (alpha[k] - b);
    }
    const d = q.map((v) => -v);
    let slope = dot(grad, d);
    if (slope >= 0) {
      // Not a descent direction: restart from steepest descent.
      S.length = 0;
      Y.length = 0;
      for (let i = 0; i < d.length; i++) d[i] = -grad[i] * 1e-3;
      slope = dot(grad, d);
    }
    let step = 1,
      next = f(x.map((v, i) => v + step * d[i]));
    while (next.value > value + 1e-4 * step * slope && step > 1e-12) {
      step /= 2;
      next = f(x.map((v, i) => v + step * d[i]));
    }
    const xn = x.map((v, i) => v + step * d[i]);
    const s = xn.map((v, i) => v - x[i]);
    const y = next.grad.map((v, i) => v - grad[i]);
    const done = Math.abs(value - next.value) <= tol * Math.max(1, Math.abs(value));
    x = xn;
    value = next.value;
    grad = next.grad;
    if (dot(s, y) > 1e-12) {
      S.push(s);
      Y.push(y);
      if (S.length > m) {
        S.shift();
        Y.shift();
      }
    }
    if (done) break;
  }
  return { x, value };
}

export type Fitted = {
  teams: Map<string, number>;
  p: Float64Array;
  n: number;
  /** Goals per shot on target and per other shot in the window. */
  coef: [number, number];
};

/** Fit on matches before `asof` within the window. `missing` gives each training match's [home, away] count. */
export function fit(all: ModelMatch[], asof: number, missing: (m: ModelMatch) => [number | null, number | null]): Fitted {
  const train = all.filter((m) => m.kickoff < asof && asof - m.kickoff <= PARAMS.windowDays * 86400000);
  const names = [...new Set(train.flatMap((m) => [m.home, m.away]))].sort();
  const teams = new Map(names.map((t, i) => [t, i]));
  const n = names.length;
  // Shot proxy coefficients from complete rows only (least squares, no intercept).
  let a11 = 0, a12 = 0, a22 = 0, b1 = 0, b2 = 0;
  const shots = (m: ModelMatch) => m.hs !== null && m.as !== null && m.hst !== null && m.ast !== null && m.hs + m.as > 0;
  for (const m of train)
    if (shots(m))
      for (const [on, tot, g] of [[m.hst!, m.hs!, m.hg], [m.ast!, m.as!, m.ag]]) {
        const off = tot - on;
        a11 += on * on; a12 += on * off; a22 += off * off; b1 += on * g; b2 += off * g;
      }
  const det = a11 * a22 - a12 * a12;
  const coef: [number, number] = det > 1e-9 ? [(b1 * a22 - b2 * a12) / det, (a11 * b2 - a12 * b1) / det] : [0, 0];
  const H = train.map((m) => teams.get(m.home)!), A = train.map((m) => teams.get(m.away)!);
  const blend = (m: ModelMatch, side: "h" | "a") => {
    const g = side === "h" ? m.hg : m.ag;
    const proxy = shots(m)
      ? side === "h"
        ? coef[0] * m.hst! + coef[1] * (m.hs! - m.hst!)
        : coef[0] * m.ast! + coef[1] * (m.as! - m.ast!)
      : g;
    return PARAMS.goalWeight * g + (1 - PARAMS.goalWeight) * proxy;
  };
  const yh = train.map((m) => blend(m, "h")), ya = train.map((m) => blend(m, "a"));
  const w = train.map((m) => Math.exp((-PARAMS.xi * (asof - m.kickoff)) / 86400000) * (m.red ? PARAMS.redWeight : 1));
  const miss = train.map((m) => missing(m).map((v) => (v === null ? 0 : v - PARAMS.missCentre)) as [number, number]);
  const f = (p: Float64Array) => {
    const g = new Float64Array(p.length);
    const home = p[2 * n], mu = p[2 * n + 1], ba = p[2 * n + 2], bd = p[2 * n + 3];
    let value = 0;
    for (let k = 0; k < train.length; k++) {
      const [mh, ma] = miss[k];
      const lh = Math.exp(mu + home + p[H[k]] + p[n + A[k]] + ba * mh + bd * ma);
      const la = Math.exp(mu + p[A[k]] + p[n + H[k]] + ba * ma + bd * mh);
      value -= w[k] * (yh[k] * Math.log(lh) - lh + ya[k] * Math.log(la) - la);
      const gh = w[k] * (lh - yh[k]), ga = w[k] * (la - ya[k]);
      g[H[k]] += gh; g[A[k]] += ga; g[n + A[k]] += gh; g[n + H[k]] += ga;
      g[2 * n] += gh; g[2 * n + 1] += gh + ga;
      g[2 * n + 2] += gh * mh + ga * ma; g[2 * n + 3] += gh * ma + ga * mh;
    }
    for (let i = 0; i < 2 * n; i++) {
      value += PARAMS.ridge * p[i] * p[i];
      g[i] += 2 * PARAMS.ridge * p[i];
    }
    return { value, grad: g };
  };
  const p0 = new Float64Array(2 * n + 4);
  p0[2 * n] = 0.2;
  p0[2 * n + 1] = 0.3;
  return { teams, p: lbfgs(f, p0).x, n, coef };
}

const pmf = (k: number, l: number) => {
  let v = Math.exp(-l);
  for (let i = 1; i <= k; i++) v *= l / i;
  return v;
};

/** Expected goals and over/under 2.5 chance for one match. Unknown teams rate as league average. */
export function predict(m: Fitted, home: string, away: string, homeMissing: number | null, awayMissing: number | null) {
  const { p, n, teams } = m;
  const at = (t: string) => (teams.has(t) ? p[teams.get(t)!] : 0);
  const de = (t: string) => (teams.has(t) ? p[n + teams.get(t)!] : 0);
  const mh = homeMissing === null ? 0 : homeMissing - PARAMS.missCentre;
  const ma = awayMissing === null ? 0 : awayMissing - PARAMS.missCentre;
  const ba = p[2 * n + 2], bd = p[2 * n + 3];
  const lh = Math.exp(p[2 * n + 1] + p[2 * n] + at(home) + de(away) + ba * mh + bd * ma);
  const la = Math.exp(p[2 * n + 1] + at(away) + de(home) + ba * ma + bd * mh);
  const rho = PARAMS.rho;
  let total = 0, over = 0;
  for (let i = 0; i <= 10; i++)
    for (let j = 0; j <= 10; j++) {
      let v = pmf(i, lh) * pmf(j, la);
      if (i === 0 && j === 0) v *= 1 - lh * la * rho;
      else if (i === 0 && j === 1) v *= 1 + lh * rho;
      else if (i === 1 && j === 0) v *= 1 + la * rho;
      else if (i === 1 && j === 1) v *= 1 - rho;
      total += v;
      if (i + j > 2.5) over += v;
    }
  return { lambdaHome: lh, lambdaAway: la, pOver: over / total };
}

export const decimal = (american: number) => (american > 0 ? 1 + american / 100 : 1 + 100 / -american);

/** The side with the higher expected return at these prices, if it clears the edge threshold. */
export function decide(pOver: number, overPrice: number | null, underPrice: number | null) {
  const evO = overPrice === null ? -Infinity : pOver * decimal(overPrice) - 1;
  const evU = underPrice === null ? -Infinity : (1 - pOver) * decimal(underPrice) - 1;
  const best = evO >= evU ? { pick: "over" as const, edge: evO } : { pick: "under" as const, edge: evU };
  return Number.isFinite(best.edge) && best.edge >= PARAMS.edge ? best : { pick: null, edge: Number.isFinite(best.edge) ? best.edge : null };
}

/** 1-unit stake profit for a graded pick (2.5 cannot push). */
export function settle(pick: "over" | "under" | null, price: number | null, hg: number, ag: number) {
  const result = hg + ag > 2.5 ? "over" : "under";
  if (!pick || price === null) return { result, profit: null };
  return { result, profit: pick === result ? decimal(price) - 1 : -1 };
}

/** One ESPN soccer summary as a model match: score, shots (null on a gap), red cards, starting XIs. */
export function parseSummary(d: any): (Omit<ModelMatch, "kickoff"> & { kickoff: number; completed: boolean }) | null {
  const comp = d?.header?.competitions?.[0];
  if (!comp) return null;
  const side: Record<string, any> = {};
  for (const c of comp.competitors || []) side[c.homeAway] = c;
  if (!side.home || !side.away) return null;
  const home = side.home.team?.displayName, away = side.away.team?.displayName;
  const stat: Record<string, Record<string, number>> = {};
  for (const t of d?.boxscore?.teams || []) {
    const s: Record<string, number> = {};
    for (const x of t.statistics || []) {
      const v = Number(x.displayValue);
      if (Number.isFinite(v)) s[x.name] = v;
    }
    stat[t.team?.displayName] = s;
  }
  const xi: Record<string, string[]> = {};
  for (const r of d?.rosters || []) xi[r.homeAway] = (r.roster || []).filter((p: any) => p.starter).map((p: any) => String(p.athlete?.id)).sort();
  const num = (team: string, k: string) => (Number.isInteger(stat[team]?.[k]) ? stat[team][k] : null);
  let hs = num(home, "totalShots"), as = num(away, "totalShots"), hst = num(home, "shotsOnTarget"), ast = num(away, "shotsOnTarget");
  if (hs === null || as === null || hst === null || ast === null || hs + as === 0) hs = as = hst = ast = null;
  const hg = Number(side.home.score), ag = Number(side.away.score);
  const kickoff = Date.parse(comp.date);
  if (!home || !away || !Number.isFinite(kickoff)) return null;
  return {
    kickoff,
    home,
    away,
    hg: Number.isInteger(hg) ? hg : NaN,
    ag: Number.isInteger(ag) ? ag : NaN,
    hs, as, hst, ast,
    red: (num(home, "redCards") ?? 0) + (num(away, "redCards") ?? 0) > 0,
    homeXI: xi.home?.length === 11 ? xi.home : [],
    awayXI: xi.away?.length === 11 ? xi.away : [],
    completed: comp.status?.type?.completed === true,
  };
}

export type Quote = { book: string; over: number; under: number; observed_at?: string };

/** FanDuel when it quotes over/under 2.5; otherwise the book with the smallest margin (fairest market). */
export function chooseRef(prices: Quote[]): Quote | null {
  const ok = prices.filter((q) => Number.isFinite(q.over) && Number.isFinite(q.under) && q.over !== 0 && q.under !== 0);
  const fd = ok.find((q) => q.book === "FanDuel");
  if (fd) return fd;
  const margin = (q: Quote) => 1 / decimal(q.over) + 1 / decimal(q.under);
  return ok.sort((a, b) => margin(a) - margin(b) || a.book.localeCompare(b.book))[0] ?? null;
}

/** Log once both XIs are out (11 starters each), or at the latest 20 minutes before kickoff. */
export function readyToLog(kickoff: number, now: number, homeXI: string[], awayXI: string[]) {
  if (kickoff <= now) return false;
  return (homeXI.length === 11 && awayXI.length === 11) || kickoff - now <= 20 * 60000;
}

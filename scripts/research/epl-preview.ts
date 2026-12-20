// Server and evaluation only. No odds, no future matches, no assumed starting XI.
import {
  fit,
  predict,
  PARAMS,
  type ModelMatch,
} from "../../supabase/functions/soccer-paper/model";

/**
 * How far each goals market trusts the model over the league's own last-365-day rate (Mike, Dec 20).
 * Chosen once, on all eleven leagues' Dec 2024 to Dec 2025 matches, before the Dec 2025 to Dec 2026
 * test that decides publication: the fitted totals swing further than results bear out.
 */
export const SHRINK = { over: 0.7, over15: 0.75, btts: 0.5 } as const;

export function forecast(
  history: ModelMatch[],
  home: string,
  away: string,
  cutoff: number,
) {
  // Exclude all matches on the target UTC day so overlapping games cannot leak.
  const day = Math.floor(cutoff / 86400000) * 86400000;
  const prior = history.filter(
    (m) => m.kickoff < day && day - m.kickoff <= PARAMS.windowDays * 86400000,
  );
  if (
    home === away ||
    prior.length < 300 ||
    [home, away].some(
      (t) =>
        prior.filter(
          (m) =>
            (m.home === t || m.away === t) && day - m.kickoff <= 365 * 86400000,
        ).length < 5,
    )
  )
    return null;
  const model = fit(prior, day, () => [null, null]);
  const { lambdaHome: h, lambdaAway: a } = predict(
    model,
    home,
    away,
    null,
    null,
  );
  if (!(h > 0 && a > 0 && h < 8 && a < 8)) return null;
  const p = [0, 0, 0];
  let total = 0,
    btts = 0,
    over15 = 0,
    over = 0;
  let ph = Math.exp(-h);
  for (let i = 0; i <= 24; i++, ph *= h / i) {
    let pa = Math.exp(-a);
    for (let j = 0; j <= 24; j++, pa *= a / j) {
      const adjustment =
        i > 1 || j > 1
          ? 0
          : [
              [-h * a, h],
              [a, -1],
            ][i][j] * PARAMS.rho;
      const mass = ph * pa * (1 + adjustment);
      p[i > j ? 0 : i === j ? 1 : 2] += mass;
      total += mass;
      if (i && j) btts += mass;
      if (i + j >= 2) over15 += mass;
      if (i + j >= 3) over += mass;
    }
  }
  // The league's rate over the 365 days before the match day, smoothed (+1/+2) as in the test.
  const year = prior.filter((m) => day - m.kickoff <= 365 * 86400000);
  const rate = (hit: (m: ModelMatch) => boolean) =>
    (year.filter(hit).length + 1) / (year.length + 2);
  const blend = (model: number, w: number, base: number) =>
    w * model + (1 - w) * base;
  return {
    p: p.map((x) => x / total),
    h,
    a,
    btts: blend(btts / total, SHRINK.btts, rate((m) => m.hg > 0 && m.ag > 0)),
    over15: blend(over15 / total, SHRINK.over15, rate((m) => m.hg + m.ag >= 2)),
    over: blend(over / total, SHRINK.over, rate((m) => m.hg + m.ag >= 3)),
    n: prior.length,
  };
}

export function evaluate(history: ModelMatch[], start: number) {
  let n = 0,
    skipped = 0,
    loss = 0,
    baseline = 0,
    correct = 0;
  const bands = Array.from({ length: 5 }, () => ({
    count: 0,
    sum: 0,
    wins: 0,
  }));
  for (const m of history.filter((x) => x.kickoff >= start)) {
    const f = forecast(history, m.home, m.away, m.kickoff);
    if (!f) {
      skipped++;
      continue;
    }
    const prior = history.filter(
      (x) => x.kickoff < Math.floor(m.kickoff / 86400000) * 86400000,
    );
    const outcome = (x: ModelMatch) =>
      x.hg > x.ag ? 0 : x.hg === x.ag ? 1 : 2;
    const actual = outcome(m);
    baseline -= Math.log(
      prior.filter((x) => outcome(x) === actual).length / prior.length,
    );
    loss -= Math.log(f.p[actual]);
    const best = Math.max(...f.p);
    const hit = Number(f.p.indexOf(best) === actual);
    const band = bands[Math.min(4, Math.floor(best * 5))];
    band.count++;
    band.sum += best;
    band.wins += hit;
    correct += hit;
    n++;
  }
  return {
    n,
    skipped,
    correct,
    loss: n ? loss / n : null,
    baseline: n ? baseline / n : null,
    bands,
  };
}

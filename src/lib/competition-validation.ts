// Which soccer forecasts members may see, the Premier League's included (Mike, Dec 19). Each league's forecast is published
// only after a walk-forward test on its own last 12 months of results beats that league's base
// rate (scripts/research/competition-backtest.ts). Each market passes or fails on its own; whatever
// fails, or a test that is out of date, stays in the admin review queue instead of going live.

export const MARKETS = ["x12", "over25", "over15", "btts"] as const;
export type Market = (typeof MARKETS)[number];
export const MARKET_NAMES: Record<Market, string> = {
  x12: "Home / draw / away",
  over25: "Over 2.5 goals",
  over15: "Over 1.5 goals",
  btts: "Both teams to score",
};
/** Minimum test matches, and how far the model must beat the base rate (paired z of log loss). */
export const GATE = { n: 200, z: 2, maxAgeDays: 120 } as const;

type Score = { model: number; base: number; z: number };
export type LeagueValidation = { n: number; markets: Record<Market, Score> };

export const VALIDATION: {
  checked: string;
  from: string;
  to: string;
  leagues: Record<string, LeagueValidation>;
} = {
  // npx tsx scripts/research/competition-backtest.ts 2026-12-20
  checked: "2026-12-20",
  from: "2025-12-20",
  to: "2026-12-19",
  leagues: {
    // Every league: team shots and red cards included, goals markets pulled toward the league rate.
    "eng.1": { n: 361, markets: { x12: { model: 1.0493, base: 1.1011, z: 3.95 }, over25: { model: 0.6891, base: 0.6954, z: 1.14 }, over15: { model: 0.5095, base: 0.517, z: 1.43 }, btts: { model: 0.6834, base: 0.6868, z: 1.07 } } },
    "esp.1": { n: 370, markets: { x12: { model: 0.9758, base: 1.0631, z: 4.92 }, over25: { model: 0.6829, base: 0.6926, z: 1.25 }, over15: { model: 0.5101, base: 0.5155, z: 0.73 }, btts: { model: 0.6826, base: 0.6842, z: 0.35 } } },
    "fra.1": { n: 277, markets: { x12: { model: 0.9978, base: 1.0769, z: 3.93 }, over25: { model: 0.6762, base: 0.6923, z: 2.17 }, over15: { model: 0.5244, base: 0.5365, z: 2 }, btts: { model: 0.6854, base: 0.6909, z: 1.46 } } },
    "ita.1": { n: 371, markets: { x12: { model: 0.9655, base: 1.0712, z: 6.3 }, over25: { model: 0.6955, base: 0.6952, z: -0.05 }, over15: { model: 0.5569, base: 0.5602, z: 0.8 }, btts: { model: 0.6885, base: 0.6947, z: 2.01 } } },
    "ger.1": { n: 288, markets: { x12: { model: 0.9846, base: 1.0695, z: 4.17 }, over25: { model: 0.6339, base: 0.6358, z: 0.23 }, over15: { model: 0.4388, base: 0.4366, z: -0.34 }, btts: { model: 0.6532, base: 0.6543, z: 0.3 } } },
    "por.1": { n: 297, markets: { x12: { model: 0.9297, base: 1.0803, z: 7 }, over25: { model: 0.6821, base: 0.6927, z: 1.18 }, over15: { model: 0.569, base: 0.5839, z: 2 }, btts: { model: 0.6934, base: 0.6951, z: 0.51 } } },
    "ned.1": { n: 296, markets: { x12: { model: 1.013, base: 1.091, z: 3.27 }, over25: { model: 0.6445, base: 0.6581, z: 2.47 }, over15: { model: 0.401, base: 0.405, z: 0.65 }, btts: { model: 0.6511, base: 0.6539, z: 0.77 } } },
    "tur.1": { n: 287, markets: { x12: { model: 0.9688, base: 1.0625, z: 5.08 }, over25: { model: 0.6702, base: 0.6847, z: 1.54 }, over15: { model: 0.511, base: 0.5287, z: 1.99 }, btts: { model: 0.6907, base: 0.6943, z: 0.69 } } },
    "ksa.1": { n: 352, markets: { x12: { model: 0.8894, base: 1.061, z: 9.05 }, over25: { model: 0.6851, base: 0.6848, z: -0.04 }, over15: { model: 0.5207, base: 0.5159, z: -0.83 }, btts: { model: 0.6849, base: 0.6897, z: 1.16 } } },
    "sco.1": { n: 233, markets: { x12: { model: 0.9538, base: 1.052, z: 4.49 }, over25: { model: 0.6775, base: 0.686, z: 1.37 }, over15: { model: 0.5236, base: 0.5178, z: -1.05 }, btts: { model: 0.687, base: 0.6913, z: 1.43 } } },
    "bra.1": { n: 361, markets: { x12: { model: 0.9977, base: 1.0409, z: 3.02 }, over25: { model: 0.7047, base: 0.6967, z: -1.38 }, over15: { model: 0.5509, base: 0.5399, z: -1.85 }, btts: { model: 0.6979, base: 0.6922, z: -1.63 } } },
  },
};

export function marketPasses(v: LeagueValidation | undefined, k: Market) {
  const s = v?.markets[k];
  return !!v && !!s && v.n >= GATE.n && s.model < s.base && s.z >= GATE.z;
}

/** Markets cleared for members in this league now; empty when untested, failing or stale. */
export function validatedMarkets(league: string, now: number, table = VALIDATION) {
  const v = table.leagues[league];
  const age = (now - Date.parse(table.checked)) / 86400000;
  if (!v || !(age <= GATE.maxAgeDays)) return new Set<Market>();
  return new Set(MARKETS.filter((k) => marketPasses(v, k)));
}

type Forecast = { p: number[]; over: number; over15: number; btts: number };
/** A forecast with only its cleared markets: null when home/draw/away itself is not cleared. */
export function gateForecast<F extends Forecast>(
  raw: F | null,
  league: string,
  now: number,
  table = VALIDATION,
) {
  const cleared = validatedMarkets(league, now, table);
  if (!raw || !cleared.has("x12")) return null;
  return {
    ...raw,
    over: cleared.has("over25") ? raw.over : null,
    over15: cleared.has("over15") ? raw.over15 : null,
    btts: cleared.has("btts") ? raw.btts : null,
  };
}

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
  // npx tsx scripts/research/competition-backtest.ts 2026-12-19
  checked: "2026-12-19",
  from: "2025-12-19",
  to: "2026-12-18",
  leagues: {
    // Premier League: shots and red cards included, as in its production forecast.
    "eng.1": { n: 356, markets: { x12: { model: 1.0504, base: 1.102, z: 3.93 }, over25: { model: 0.69, base: 0.6958, z: 0.7 }, over15: { model: 0.5126, base: 0.5207, z: 1.12 }, btts: { model: 0.6853, base: 0.6876, z: 0.35 } } },
    "esp.1": { n: 367, markets: { x12: { model: 0.9826, base: 1.0646, z: 3.99 }, over25: { model: 0.6844, base: 0.6929, z: 0.59 }, over15: { model: 0.5221, base: 0.518, z: -0.35 }, btts: { model: 0.6899, base: 0.6828, z: -0.62 } } },
    "fra.1": { n: 277, markets: { x12: { model: 1.0072, base: 1.0769, z: 3.09 }, over25: { model: 0.6847, base: 0.6923, z: 0.64 }, over15: { model: 0.5326, base: 0.5365, z: 0.33 }, btts: { model: 0.6869, base: 0.6909, z: 0.41 } } },
    "ita.1": { n: 368, markets: { x12: { model: 0.955, base: 1.0707, z: 5.46 }, over25: { model: 0.7038, base: 0.6954, z: -0.88 }, over15: { model: 0.5658, base: 0.5625, z: -0.45 }, btts: { model: 0.6841, base: 0.6947, z: 1.43 } } },
    "ger.1": { n: 284, markets: { x12: { model: 0.982, base: 1.0696, z: 3.53 }, over25: { model: 0.6411, base: 0.636, z: -0.28 }, over15: { model: 0.4498, base: 0.4402, z: -0.67 }, btts: { model: 0.6629, base: 0.6564, z: -0.52 } } },
    "por.1": { n: 296, markets: { x12: { model: 0.9266, base: 1.0788, z: 5.66 }, over25: { model: 0.6882, base: 0.692, z: 0.25 }, over15: { model: 0.5752, base: 0.5854, z: 0.84 }, btts: { model: 0.7018, base: 0.6951, z: -0.74 } } },
    "ned.1": { n: 293, markets: { x12: { model: 1.0237, base: 1.0904, z: 2.54 }, over25: { model: 0.643, base: 0.6583, z: 1.38 }, over15: { model: 0.3969, base: 0.4013, z: 0.48 }, btts: { model: 0.6523, base: 0.6541, z: 0.2 } } },
    "tur.1": { n: 285, markets: { x12: { model: 0.963, base: 1.0598, z: 4.12 }, over25: { model: 0.6745, base: 0.6824, z: 0.48 }, over15: { model: 0.5097, base: 0.5263, z: 1.31 }, btts: { model: 0.6973, base: 0.694, z: -0.26 } } },
    "ksa.1": { n: 352, markets: { x12: { model: 0.8877, base: 1.061, z: 7.69 }, over25: { model: 0.6949, base: 0.6848, z: -0.8 }, over15: { model: 0.5322, base: 0.5159, z: -1.68 }, btts: { model: 0.6892, base: 0.6897, z: 0.05 } } },
    "sco.1": { n: 229, markets: { x12: { model: 0.9501, base: 1.0498, z: 3.89 }, over25: { model: 0.6735, base: 0.6856, z: 1.1 }, over15: { model: 0.5309, base: 0.517, z: -1.38 }, btts: { model: 0.6799, base: 0.6912, z: 1.82 } } },
    "bra.1": { n: 361, markets: { x12: { model: 0.9996, base: 1.0409, z: 2.41 }, over25: { model: 0.703, base: 0.6967, z: -0.73 }, over15: { model: 0.5518, base: 0.5399, z: -1.52 }, btts: { model: 0.7039, base: 0.6922, z: -1.85 } } },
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

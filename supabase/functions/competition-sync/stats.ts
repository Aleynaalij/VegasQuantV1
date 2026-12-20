/**
 * Team shots and red cards from one ESPN scoreboard event, as the goals model reads them (Mike,
 * Dec 20). The competition forecast, the Premier League forecast and the walk-forward test
 * (scripts/research/competition-backtest.ts) all parse with this function, so the validated input
 * is the published input. A count ESPN did not record is null, never zero: that match then falls
 * back to goals in the model.
 */
export type BoxStats = {
  hs: number | null;
  as: number | null;
  hst: number | null;
  ast: number | null;
  red: boolean;
};

type Stat = { name?: unknown; displayValue?: unknown };
type Side = { homeAway?: unknown; statistics?: unknown };

function count(side: Side | undefined, name: string) {
  const rows = Array.isArray(side?.statistics)
    ? (side.statistics as Stat[]).filter((s) => s?.name === name)
    : [];
  const v = rows.length === 1 ? rows[0].displayValue : null;
  if (typeof v !== "string" && typeof v !== "number") return null;
  const n = Number(v);
  return String(v).trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 99 ? n : null;
}

export function boxStats(event: unknown): BoxStats {
  const c = (event as { competitions?: unknown[] } | null)?.competitions?.[0] as
    | { competitors?: Side[]; details?: { redCard?: unknown }[] }
    | undefined;
  const sides = Array.isArray(c?.competitors) ? c.competitors : [];
  const side = (s: string) => {
    const found = sides.filter((x) => x?.homeAway === s);
    return found.length === 1 ? found[0] : undefined;
  };
  const h = side("home"),
    a = side("away");
  let hs = count(h, "totalShots"),
    as = count(a, "totalShots"),
    hst = count(h, "shotsOnTarget"),
    ast = count(a, "shotsOnTarget");
  // All four or none: a partial or contradictory line (more on target than shots) is a gap.
  if (
    hs === null || as === null || hst === null || ast === null ||
    hst > hs || ast > as || hs + as === 0
  )
    hs = as = hst = ast = null;
  const red = Array.isArray(c?.details) && c.details.some((x) => x?.redCard === true);
  return { hs, as, hst, ast, red };
}

/** A stored game's stats as model input; anything malformed reads as a gap with no red card. */
export function readStats(v: unknown): BoxStats {
  const s = v as Partial<Record<keyof BoxStats, unknown>> | null;
  const n = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 99 ? x : null);
  const hs = n(s?.hs), as = n(s?.as), hst = n(s?.hst), ast = n(s?.ast);
  const ok = hs !== null && as !== null && hst !== null && ast !== null && hst <= hs && ast <= as && hs + as > 0;
  return ok
    ? { hs, as, hst, ast, red: s?.red === true }
    : { hs: null, as: null, hst: null, ast: null, red: s?.red === true };
}

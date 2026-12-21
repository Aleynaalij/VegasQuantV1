// Adapted from #491 dd68cba. Research only, isolated from production pricing.
export type PointSample = {
  pts: number | null;
  min: number | null;
  at: string;
  opponentTeam: string;
  available: string;
};
type GameStat = PointSample & { pts: number; min: number };

export type DefenseTier = "Strong" | "Middle" | "Weak";
export type DefenseGame = {
  id: string;
  tipoff: string;
  away: string;
  home: string;
  awayPoints: number;
  homePoints: number;
  possessions: number;
  available: string;
};
export type DefenseHistory = Map<string, Map<string, DefenseTier>>;

const eastern = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const day = (s: string) => {
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? eastern.format(ms) : null;
};
const TIERS = ["Strong", "Middle", "Weak"] as const;

/** Final regular-season results only. Each game is graded with results before its Eastern day. */
export function defenseHistory(
  games: DefenseGame[],
  upcoming: string[],
): DefenseHistory {
  const buckets = new Map<string, DefenseGame[]>();
  const ids = new Set<string>();
  for (const g of games) {
    const d = day(g.available);
    if (!(Date.parse(g.available) >= Date.parse(g.tipoff))) continue;
    if (
      !d ||
      ids.has(g.id) ||
      !g.away ||
      !g.home ||
      g.away === g.home ||
      ![g.awayPoints, g.homePoints, g.possessions].every(Number.isFinite) ||
      g.awayPoints <= 0 ||
      g.homePoints <= 0 ||
      g.possessions <= 0
    )
      continue;
    ids.add(g.id);
    const rows = buckets.get(d) ?? [];
    rows.push(g);
    buckets.set(d, rows);
  }
  const dates = new Set([
    ...buckets.keys(),
    ...games.map((g) => day(g.tipoff)).filter((d): d is string => d !== null),
    ...upcoming.map(day).filter((d): d is string => d !== null),
  ]);
  const result: DefenseHistory = new Map();
  const totals = new Map<
    string,
    { games: number; points: number; possessions: number }
  >();
  for (const d of [...dates].sort()) {
    const ranked = [...totals]
      .filter(([, t]) => t.games >= 5)
      .map(([team, t]) => ({ team, rate: t.points / t.possessions }))
      .sort((a, b) => a.rate - b.rate || a.team.localeCompare(b.team));
    const tiers = new Map<string, DefenseTier>();
    if (ranked.length >= 20) {
      let start = 0;
      for (let i = 0; i < ranked.length; i++) {
        if (i === 0 || ranked[i].rate !== ranked[i - 1].rate) start = i;
        const t =
          start < ranked.length / 3
            ? 0
            : start < (2 * ranked.length) / 3
              ? 1
              : 2;
        tiers.set(ranked[i].team, TIERS[t]);
      }
    }
    result.set(d, tiers);
    for (const g of buckets.get(d) ?? []) {
      for (const [team, points] of [
        [g.away, g.homePoints],
        [g.home, g.awayPoints],
      ] as const) {
        const t = totals.get(team) ?? { games: 0, points: 0, possessions: 0 };
        totals.set(team, {
          games: t.games + 1,
          points: t.points + points,
          possessions: t.possessions + g.possessions,
        });
      }
    }
  }
  return result;
}

export type PointsDefenseContext = {
  tonight: DefenseTier | null;
  season: number;
  recent: number[];
  splits: Record<
    DefenseTier,
    { games: number; average: number | null; overs: number; pushes: number }
  >;
  /** Same-tier per-minute scoring, shrunk toward player's overall season rate. */
  rate: number | null;
  baselineRate: number | null;
};

export function pointsDefenseContext(
  games: PointSample[],
  history: DefenseHistory,
  opponent: string,
  tipoff: string,
  line: number,
): PointsDefenseContext {
  const date = day(tipoff);
  const tonight = date ? (history.get(date)?.get(opponent) ?? null) : null;
  const all = games.filter((g): g is GameStat => {
    const d = g.at ? day(g.at) : null;
    return (
      !!date &&
      !!d &&
      d < date &&
      Date.parse(g.available) >= Date.parse(g.at) &&
      Date.parse(g.available) < Date.parse(tipoff) &&
      g.pts != null &&
      g.min != null &&
      Number.isFinite(g.pts) &&
      g.pts >= 0 &&
      Number.isFinite(g.min) &&
      g.min > 0
    );
  });
  const by: Record<DefenseTier, GameStat[]> = {
    Strong: [],
    Middle: [],
    Weak: [],
  };
  for (const g of all) {
    const tier =
      g.opponentTeam && g.at
        ? history.get(day(g.at)!)?.get(g.opponentTeam)
        : null;
    if (tier) by[tier].push(g);
  }
  const total = (list: GameStat[], key: "pts" | "min") =>
    list.reduce((sum, g) => sum + g[key], 0);
  const split = (list: GameStat[]) => ({
    games: list.length,
    average: list.length
      ? Math.round((total(list, "pts") / list.length) * 10) / 10
      : null,
    overs: list.filter((g) => g.pts > line).length,
    pushes: list.filter((g) => g.pts === line).length,
  });
  const comparable = tonight ? by[tonight] : [];
  const allMinutes = total(all, "min");
  const comparableMinutes = total(comparable, "min");
  // Four typical games of prior weight: a tiny or low-minute split cannot dominate.
  const baselineRate = all.length >= 5 ? total(all, "pts") / allMinutes : null;
  const priorMinutes = all.length ? (4 * allMinutes) / all.length : 0;
  const rate =
    baselineRate != null && comparable.length >= 3 && comparableMinutes >= 45
      ? (total(comparable, "pts") + priorMinutes * baselineRate) /
        (comparableMinutes + priorMinutes)
      : null;
  return {
    tonight,
    season: all.length,
    recent: all
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .slice(0, 5)
      .map((g) => g.pts),
    rate,
    baselineRate,
    splits: {
      Strong: split(by.Strong),
      Middle: split(by.Middle),
      Weak: split(by.Weak),
    },
  };
}

export function threshold(raw: string) {
  const v = raw.trim();
  return /^\d{1,3}(?:\.\d+)?$/.test(v) ? Number(v) : null;
}

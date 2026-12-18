// Pure selection logic for the NBA matchup cheat sheet: hit rates at stored
// FanDuel lines, reference thresholds when no line is stored, the matchup
// read and the form checks. Everything here is descriptive history; nothing
// is a projection.

export type GameLine = {
  minutes: number | null;
  points: number | null;
  rebounds: number | null;
  assists: number | null;
  threes: number | null;
};
export type BoardPlayer = { name: string; minutes: number | null; log: GameLine[] };
export type PropMarket =
  | "player_points"
  | "player_rebounds"
  | "player_assists"
  | "player_threes"
  | "player_points_rebounds_assists";
export const propMarkets: PropMarket[] = [
  "player_points",
  "player_rebounds",
  "player_assists",
  "player_threes",
  "player_points_rebounds_assists",
];
export const marketShort: Record<PropMarket, string> = {
  player_points: "PTS",
  player_rebounds: "REB",
  player_assists: "AST",
  player_threes: "3PM",
  player_points_rebounds_assists: "PRA",
};
const altStep: Record<PropMarket, number> = {
  player_points: 3,
  player_rebounds: 2,
  player_assists: 2,
  player_threes: 1,
  player_points_rebounds_assists: 5,
};
export type StoredLine = {
  market: PropMarket;
  point: number;
  over: number;
  under: number;
};
export type BoardRow = {
  player: string;
  team: number;
  minutes: number | null;
  market: PropMarket;
  /** "Over"/"Under" at a stored line, or "Ref" for an N+ reference threshold */
  side: "Over" | "Under" | "Ref";
  point: number;
  price: number | null;
  values: number[];
  hits: boolean[];
};

export const statValue = (g: GameLine, m: PropMarket): number | null => {
  if (m === "player_points_rebounds_assists")
    return g.points === null || g.rebounds === null || g.assists === null
      ? null
      : g.points + g.rebounds + g.assists;
  const key = (
    {
      player_points: "points",
      player_rebounds: "rebounds",
      player_assists: "assists",
      player_threes: "threes",
    } as const
  )[m];
  return g[key];
};
export const nameKey = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[^a-zA-Z]/g, "")
    .toLowerCase();

const hit = (side: BoardRow["side"], v: number, point: number) =>
  side === "Over" ? v > point : side === "Under" ? v < point : v >= point;

export function hitCount(row: Pick<BoardRow, "hits">, last?: number) {
  const hits = last === undefined ? row.hits : row.hits.slice(0, last);
  return { hit: hits.filter(Boolean).length, of: hits.length };
}
const rate = (row: BoardRow, last?: number) => {
  const { hit, of } = hitCount(row, last);
  return of ? hit / of : 0;
};
const score = (row: BoardRow) =>
  0.5 * rate(row, 10) + 0.3 * rate(row) + 0.2 * rate(row, 5);

function row(
  p: BoardPlayer,
  team: number,
  market: PropMarket,
  side: BoardRow["side"],
  point: number,
  price: number | null,
): BoardRow {
  const values = p.log
    .slice(0, 20)
    .map((g) => statValue(g, market))
    .filter((v): v is number => typeof v === "number");
  return {
    player: p.name,
    team,
    minutes: p.minutes,
    market,
    side,
    point,
    price,
    values,
    hits: values.map((v) => hit(side, v, point)),
  };
}

/** The N+ threshold about four in five recent appearances reached. */
export function referencePoint(values: number[]) {
  if (values.length < 5) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted[Math.floor(0.2 * (sorted.length - 1))];
  return n >= 2 ? n : null;
}

const MIN_GAMES = 5;
const PER_TEAM = 4;

/**
 * For each team, the strongest player rows: lines priced by FanDuel first,
 * then reference thresholds for regular rotation players when fewer than four
 * players have a stored line. One row per player.
 */
export function playerBoard(
  teams: { players: BoardPlayer[] }[],
  lines: (name: string) => StoredLine[],
): BoardRow[] {
  return teams.flatMap((t, team) => {
    const priced = t.players.flatMap((p) => {
      const options = lines(p.name).flatMap((l) =>
        (["Over", "Under"] as const).map((side) =>
          row(p, team, l.market, side, l.point, side === "Over" ? l.over : l.under),
        ),
      );
      const best = options
        .filter((r) => r.values.length >= MIN_GAMES)
        .sort((a, b) => score(b) - score(a) || (b.price ?? 0) - (a.price ?? 0))[0];
      return best ? [best] : [];
    });
    priced.sort((a, b) => score(b) - score(a));
    const rows = priced.slice(0, PER_TEAM);
    const used = new Set(rows.map((r) => nameKey(r.player)));
    for (const p of t.players) {
      if (rows.length >= PER_TEAM) break;
      if (used.has(nameKey(p.name)) || (p.minutes ?? 0) < 18) continue;
      const refs = (
        ["player_points", "player_rebounds", "player_assists"] as const
      ).flatMap((m) => {
        const values = p.log
          .slice(0, 20)
          .map((g) => statValue(g, m))
          .filter((v): v is number => typeof v === "number");
        const point = referencePoint(values);
        return point === null ? [] : [row(p, team, m, "Ref", point, null)];
      });
      const best = refs.sort((a, b) => score(b) - score(a))[0];
      if (best) {
        rows.push(best);
        used.add(nameKey(p.name));
      }
    }
    return rows;
  });
}

export const median = (values: number[]) => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b),
    m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (values: number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export const lineLabel = (r: BoardRow) =>
  r.side === "Ref"
    ? `${fmt(r.point)}+ ${marketShort[r.market]}`
    : `${r.side === "Over" ? "O" : "U"} ${fmt(r.point)} ${marketShort[r.market]}`;

export type FormCheck = {
  player: string;
  team: number;
  tag: string;
  count: string;
  note: string;
};

/** Three context notes on distinct board players: line sensitivity, trend, median. */
export function formChecks(rows: BoardRow[]): FormCheck[] {
  const out: FormCheck[] = [];
  const taken = new Set<string>();
  const pick = (candidates: BoardRow[]) =>
    candidates.find((r) => !taken.has(r.player) && r.values.length >= 10);
  const ranked = [...rows].sort((a, b) => score(b) - score(a));

  const sens = pick(ranked);
  if (sens) {
    taken.add(sens.player);
    const step = altStep[sens.market];
    const alt =
      sens.side === "Under" ? sens.point - step : sens.point + step;
    const altHits = sens.values.filter((v) => hit(sens.side, v, alt)).length;
    const { hit: h, of } = hitCount(sens);
    out.push({
      player: sens.player,
      team: sens.team,
      tag: lineLabel(sens),
      count: `${h}/${of}`,
      note: `Move the line to ${lineLabel({ ...sens, point: alt })} and the count drops to ${altHits} of ${of}.`,
    });
  }

  const trend = pick(
    [...rows].sort((a, b) => {
      const d = (r: BoardRow) =>
        Math.abs((mean(r.values.slice(0, 5)) ?? 0) - (mean(r.values.slice(5, 10)) ?? 0)) /
        Math.max(1, mean(r.values.slice(0, 10)) ?? 1);
      return d(b) - d(a);
    }),
  );
  if (trend) {
    taken.add(trend.player);
    const { hit: h, of } = hitCount(trend);
    out.push({
      player: trend.player,
      team: trend.team,
      tag: lineLabel(trend),
      count: `${h}/${of}`,
      note: `His last five games averaged ${mean(trend.values.slice(0, 5))!.toFixed(1)} ${marketShort[trend.market]}, compared with ${mean(trend.values.slice(5, 10))!.toFixed(1)} in the five before.`,
    });
  }

  const ceiling = pick(ranked);
  if (ceiling) {
    const step = altStep[ceiling.market];
    const high = Math.ceil(
      ceiling.side === "Ref" ? ceiling.point + step : ceiling.point + step,
    );
    const reached = ceiling.values.filter((v) => v >= high).length;
    const { hit: h, of } = hitCount(ceiling);
    out.push({
      player: ceiling.player,
      team: ceiling.team,
      tag: lineLabel(ceiling),
      count: `${h}/${of}`,
      note: `His median was ${fmt(median(ceiling.values)!)} ${marketShort[ceiling.market]} over that span. He reached ${high}+ in ${reached} games.`,
    });
  }
  return out;
}

// ---- Matchup read -----------------------------------------------------------

export type TeamStat = "points" | "rebounds" | "assists" | "threes";
export type TeamFinal = {
  points: number;
  against: number;
  box: Partial<Record<TeamStat, number | null>>;
  allowed: Partial<Record<TeamStat, number | null>>;
};
export type ReadTeam = {
  name: string;
  short: string;
  finals: TeamFinal[];
  players: BoardPlayer[];
};
export type Edge = {
  team: number;
  stat: TeamStat;
  /** what this team usually produces */
  usual: number;
  /** what the opponent has allowed */
  allowed: number;
  gap: number;
  sample: number;
  leaders: { name: string; avg: number }[];
};
const statLabel: Record<TeamStat, string> = {
  points: "points",
  rebounds: "rebounds",
  assists: "assists",
  threes: "made threes",
};
export const edgeStatLabel = (s: TeamStat) => statLabel[s];

const forValue = (f: TeamFinal, s: TeamStat) =>
  s === "points" ? f.points : (f.box[s] ?? null);
const allowedValue = (f: TeamFinal, s: TeamStat) =>
  s === "points" ? f.against : (f.allowed[s] ?? null);
const avgOf = (values: (number | null)[]) => {
  const v = values.filter((n): n is number => typeof n === "number");
  return v.length === values.length ? mean(v) : null;
};

export const READ_MIN_FINALS = 5;

/** Every team/stat comparison of usual production against the opponent's allowance. */
export function matchupEdges(teams: [ReadTeam, ReadTeam]): Edge[] {
  if (teams.some((t) => t.finals.length < READ_MIN_FINALS)) return [];
  const stats: TeamStat[] = ["points", "rebounds", "assists", "threes"];
  // Compare the same window on both sides: each team's most recent finals,
  // trimmed to the shorter history.
  const sample = Math.min(teams[0].finals.length, teams[1].finals.length);
  const recent = teams.map((t) => ({ ...t, finals: t.finals.slice(0, sample) }));
  return recent.flatMap((t, i) => {
    const o = recent[1 - i];
    return stats.flatMap((stat) => {
      const usual = avgOf(t.finals.map((f) => forValue(f, stat)));
      const allowed = avgOf(o.finals.map((f) => allowedValue(f, stat)));
      if (usual === null || allowed === null || usual <= 0) return [];
      const leaders = t.players
        .map((p) => {
          const v = p.log
            .slice(0, 20)
            .map((g) => (stat === "points" ? g.points : g[stat]))
            .filter((n): n is number => typeof n === "number");
          return { name: p.name, avg: v.length >= READ_MIN_FINALS ? mean(v)! : -1 };
        })
        .filter((p) => p.avg >= 0)
        .sort((a, b) => b.avg - a.avg)
        .slice(0, 2);
      return [
        {
          team: i,
          stat,
          usual,
          allowed,
          gap: (allowed - usual) / usual,
          sample,
          leaders,
        },
      ];
    });
  });
}

export type MatchupRead = {
  headline: [string, string];
  lead: string;
  attack: Edge | null;
  consider: Edge | null;
  tighter: Edge | null;
};

const opens: Record<TeamStat, string> = {
  points: "can push the scoring",
  rebounds: "can win the glass",
  assists: "can move the ball",
  threes: "can find threes",
};
const closes: Record<TeamStat, string> = {
  points: "meets a tougher defense",
  rebounds: "faces a tough glass",
  assists: "faces a tight passing lane",
  threes: "faces a tight three-point lane",
};

export function matchupRead(teams: [ReadTeam, ReadTeam]): MatchupRead | null {
  const edges = matchupEdges(teams);
  if (!edges.length) return null;
  const byGap = [...edges].sort((a, b) => b.gap - a.gap);
  const attack = byGap[0].gap > 0 ? byGap[0] : null;
  const consider = attack
    ? (byGap.find((e) => e.team !== attack.team && e.gap > 0) ??
      byGap.find((e) => e !== attack && e.gap > 0) ??
      null)
    : null;
  const tighter = byGap[byGap.length - 1].gap < 0 ? byGap[byGap.length - 1] : null;
  // Every comparison can be exactly even; fall back to the first one.
  const first = attack ?? tighter ?? byGap[0];
  // The second line speaks for the other team: its best opening, else the
  // tightest spot it faces.
  const other = byGap.filter((e) => e.team !== first.team);
  const second = other.length
    ? other[0].gap > 0
      ? other[0]
      : other[other.length - 1]
    : first;
  const phrase = (e: Edge) =>
    `${teams[e.team].short} ${e.gap > 0 ? opens[e.stat] : e.gap < 0 ? closes[e.stat] : `meets an even ${e.stat === "threes" ? "three-point" : e.stat.replace(/s$/, "")} matchup`}.`;
  const o = (e: Edge) => teams[1 - e.team];
  return {
    headline: [phrase(first), phrase(second)].map((s) => s.toUpperCase()) as [
      string,
      string,
    ],
    lead: `${o(first).short} has allowed ${first.allowed.toFixed(1)} ${statLabel[first.stat]} per game over its last ${first.sample} finals; ${teams[first.team].short} averages ${first.usual.toFixed(1)}.`,
    attack,
    consider,
    tighter,
  };
}

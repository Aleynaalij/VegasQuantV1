/**
 * Shot chart zones, on/off splits, team pace and line history for the player page. Pure functions
 * over recorded rows (nba_shots, nba_player_onoff, nba_team_box) and stored book quotes only.
 *
 * Court coordinates are ESPN's, in feet: x runs 0-50 across the court, y runs out from the hoop.
 */
export type ShotRow = {
  game_id: string;
  x: number | null;
  y: number | null;
  made: boolean;
  three: boolean;
};
export type OnOffRow = {
  game_id: string;
  seconds: number;
  team_pts: number;
  opp_pts: number;
};
export type TeamBoxRow = {
  game_id: string;
  side: "away" | "home";
  periods: number;
  fga: number;
  fta: number;
  oreb: number;
  tov: number;
};

export const RIM: [number, number] = [25, 0];
export const shotFeet = (x: number, y: number) =>
  Math.hypot(x - RIM[0], y - RIM[1]);

export type Zone = "rim" | "paint" | "mid" | "corner3" | "arc3";
export const ZONES: { key: Zone; label: string }[] = [
  { key: "rim", label: "At the rim" },
  { key: "paint", label: "Paint" },
  { key: "mid", label: "Mid-range" },
  { key: "corner3", label: "Corner 3" },
  { key: "arc3", label: "Above the break 3" },
];
/** Rim within 4 feet; paint is the 16-foot lane to the free-throw line; corner 3s sit below 9 feet. */
export function zoneOf(s: ShotRow): Zone | null {
  if (s.x == null || s.y == null) return null;
  if (s.three) return s.y < 9 ? "corner3" : "arc3";
  if (shotFeet(s.x, s.y) < 4) return "rim";
  return s.x >= 17 && s.x <= 33 && s.y < 14 ? "paint" : "mid";
}

export type ZoneLine = {
  key: Zone;
  label: string;
  made: number;
  att: number;
  pct: number | null;
  /** Share of his charted attempts, in percent. */
  share: number;
};
export function zoneSplits(shots: ShotRow[]): ZoneLine[] {
  const charted = shots.filter((s) => zoneOf(s) != null);
  return ZONES.map(({ key, label }) => {
    const mine = charted.filter((s) => zoneOf(s) === key);
    const made = mine.filter((s) => s.made).length;
    return {
      key,
      label,
      made,
      att: mine.length,
      pct: mine.length ? Math.round((made / mine.length) * 100) : null,
      share: charted.length
        ? Math.round((mine.length / charted.length) * 100)
        : 0,
    };
  });
}

/** Seconds in a game of this many periods (12-minute quarters, 5-minute overtimes). */
export const gameSeconds = (periods: number) => 2880 + 300 * (periods - 4);

export type OnOffSplit = {
  games: number;
  /** Team points for minus against per 48 minutes with him on, and with him off. */
  on: { minutes: number; net: number | null };
  off: { minutes: number; net: number | null };
};
/**
 * His team's scoring margin per 48 minutes with him on the floor and off it, over the games where
 * on/off, the final score and the game length are all recorded. Off-court is the game minus his
 * stints. Null margins when there are no minutes on that side.
 */
export function onOffSplit(
  rows: OnOffRow[],
  finals: Map<string, { team: number; opp: number; periods: number }>,
): OnOffSplit {
  let onS = 0,
    onNet = 0,
    offS = 0,
    offNet = 0,
    games = 0;
  for (const r of rows) {
    const f = finals.get(r.game_id);
    if (!f) continue;
    games++;
    onS += r.seconds;
    onNet += r.team_pts - r.opp_pts;
    offS += gameSeconds(f.periods) - r.seconds;
    offNet += f.team - r.team_pts - (f.opp - r.opp_pts);
  }
  const per48 = (net: number, s: number) =>
    s > 0 ? Math.round((net / s) * 2880 * 10) / 10 : null;
  return {
    games,
    on: { minutes: Math.round(onS / 60), net: per48(onNet, onS) },
    off: { minutes: Math.round(offS / 60), net: per48(offNet, offS) },
  };
}

/** Possessions: field goal attempts + 0.44 x free throw attempts - offensive rebounds + turnovers. */
export const possessions = (
  t: Pick<TeamBoxRow, "fga" | "fta" | "oreb" | "tov">,
) => t.fga + 0.44 * t.fta - t.oreb + t.tov;

export type TeamPace = {
  team: string;
  games: number;
  pace: number;
  rank: number;
};
/**
 * Season pace per team: both sides' possessions averaged, per 48 minutes, averaged over the team's
 * games with both sides' box recorded. Rank 1 is the fastest.
 */
export function teamPace(
  rows: TeamBoxRow[],
  games: Map<string, { away_team: string; home_team: string }>,
): TeamPace[] {
  const byGame = new Map<string, TeamBoxRow[]>();
  for (const r of rows)
    byGame.set(r.game_id, [...(byGame.get(r.game_id) || []), r]);
  const acc = new Map<string, number[]>();
  for (const [id, sides] of byGame) {
    const g = games.get(id);
    if (!g || sides.length !== 2) continue;
    const pace =
      ((possessions(sides[0]) + possessions(sides[1])) / 2) *
      (2880 / gameSeconds(sides[0].periods));
    for (const team of [g.away_team, g.home_team])
      acc.set(team, [...(acc.get(team) || []), pace]);
  }
  return [...acc]
    .map(([team, p]) => ({
      team,
      games: p.length,
      pace: Math.round((p.reduce((a, b) => a + b, 0) / p.length) * 10) / 10,
    }))
    .sort((a, b) => b.pace - a.pace || a.team.localeCompare(b.team))
    .map((t, i) => ({ ...t, rank: i + 1 }));
}

export type LinePoint = {
  at: string;
  line: number;
  over: number | null;
  under: number | null;
};
type PropSnapshot = {
  recorded_at: string;
  observed_at?: string | null;
  payload?: {
    book?: string;
    market?: string;
    outcomes?: {
      name?: string;
      description?: string;
      point?: number;
      price?: number;
    }[];
  };
};
/**
 * One book's line for him in one market over time, oldest first: one point per stored snapshot
 * that quotes him, keeping only the snapshots where the line or a price changed. When a snapshot
 * quotes several lines (alternates), the one nearest the previous point is kept.
 */
export function lineHistory(
  snapshots: PropSnapshot[],
  player: string,
  market: string,
  book = "FanDuel",
  key: (s: string) => string = (s) => s.toLowerCase().trim(),
): LinePoint[] {
  const out: LinePoint[] = [];
  const mine = snapshots
    .filter((s) => s.payload?.book === book && s.payload?.market === market)
    .sort((a, b) =>
      (a.observed_at || a.recorded_at).localeCompare(
        b.observed_at || b.recorded_at,
      ),
    );
  for (const s of mine) {
    const lines = new Map<number, LinePoint>();
    for (const o of s.payload?.outcomes || []) {
      if (key(o.description || "") !== key(player)) continue;
      if (typeof o.point !== "number" || typeof o.price !== "number") continue;
      if (o.name !== "Over" && o.name !== "Under") continue;
      const p = lines.get(o.point) || {
        at: s.observed_at || s.recorded_at,
        line: o.point,
        over: null,
        under: null,
      };
      if (o.name === "Over") p.over = o.price;
      else p.under = o.price;
      lines.set(o.point, p);
    }
    if (!lines.size) continue;
    const prev = out[out.length - 1];
    const pick = [...lines.values()].sort(
      (a, b) =>
        Math.abs(a.line - (prev?.line ?? a.line)) -
          Math.abs(b.line - (prev?.line ?? b.line)) || a.line - b.line,
    )[0];
    if (
      prev &&
      prev.line === pick.line &&
      prev.over === pick.over &&
      prev.under === pick.under
    )
      continue;
    out.push(pick);
  }
  return out;
}

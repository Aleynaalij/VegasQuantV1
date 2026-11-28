/**
 * Who is out tonight, in the projected minutes (Mike, 2026-11-28: "if Embiid and Maxey are out I'd
 * expect the bench guard to play 30 minutes, not sit under 11.5"). Projected minutes come from a
 * player's own last five games, so a rotation teammate who played those games and sits tonight leaves
 * minutes the projection never handed out.
 *
 * Each absent teammate (ABSENT_MIN projected minutes or more) leaves his projected minutes, scaled by
 * how many of this player's last five games he played (a long absence is already in the baseline).
 * SHARE of that goes to the remaining rotation, never more than the team's 240 minutes leave after
 * their baselines, split in proportion to their minutes with double weight at the absent player's
 * position, and capped at MINUTES_CAP. Per-minute production is unchanged.
 *
 * Calibrated on the 2026-27 replay (scripts/nba-availability/replay.ts: every player game projected
 * from the games before it; out = the 24+ minute teammates who did not play, everyone else assumed
 * available, as the app assumes for players the injury report does not list). On the 1,693 player
 * games with such a teammate out, points bias (actual − projection) fell from +1.04 to +0.45 and mean
 * absolute error from 4.79 to 4.74, minutes error from 4.93 to 4.73; where the player gained 4+ minutes
 * (168), points bias fell from +2.94 to +0.30 and error from 6.18 to 5.76. Rebounds were unchanged. A
 * per-minute usage bump and blending his own games without the teammate both made it worse, so
 * neither is here.
 */
import {
  nameKey,
  projectedMinutes,
  restDays,
  type GameStat,
  type Injury,
  type PlayerLine,
} from "./nba-research-tab";

export const ABSENT_MIN = 24;
export const SHARE = 1;
export const MINUTES_CAP = 38;
const TEAM_MINUTES = 240;
const SAME_POSITION = 2;
const RECENT = 5;
const ROTATION = 8;

export type Availability = {
  /** Projected minutes before and after tonight's absences. */
  base: number;
  minutes: number;
  /** Absent teammates whose minutes were in his recent games, most minutes first. */
  out: string[];
};

/** Knobs the replay calibrates; the app uses the defaults above. */
export type Tune = { absentMin: number; share: number };

/** Statuses that mean he is not playing tonight (the same ones the "w/o" splits use). */
const NOT_PLAYING = new Set(["Out", "Doubtful"]);

/** Name keys of the players on `team` the injury report lists Out or Doubtful. */
export function outTonight(injuries: Injury[], team: string): Set<string> {
  return new Set(
    injuries
      .filter((i) => i.team === team && NOT_PLAYING.has(i.status))
      .map((i) => nameKey(i.player)),
  );
}

/** "+6.2 min · Embiid, Maxey out" for a change of a minute or more, else null. */
export function availabilityNote(a: Availability | null | undefined) {
  if (!a || !a.out.length) return null;
  const gain = Math.round((a.minutes - a.base) * 10) / 10;
  if (gain < 1) return null;
  const last = (n: string) => n.split(" ").slice(-1)[0];
  return `+${gain} min · ${a.out.slice(0, 3).map(last).join(", ")} out`;
}

const teamGames = (l: PlayerLine, team: string) =>
  l.games.filter((g) => g.min > 0 && g.team === team);
const ids = (games: GameStat[]) =>
  new Set(games.map((g) => g.game).filter((id): id is string => !!id));
const group = (p: string | null) => (p || "").slice(0, 1).toUpperCase();

/**
 * Tonight's projected minutes for `player` given who on his team is out (`out`: name keys).
 * `teammates` are season lines (only his current team's are used). Null without a baseline; with
 * nobody relevant out, minutes equal the baseline.
 */
export function availabilityAdjust(
  player: PlayerLine,
  teammates: PlayerLine[],
  out: Set<string>,
  base: number | null,
  tune: Partial<Tune> = {},
): Availability | null {
  if (base == null) return null;
  const { absentMin, share } = { absentMin: ABSENT_MIN, share: SHARE, ...tune };
  const team = player.team;
  const self = nameKey(player.player);
  const recent = ids(teamGames(player, team).slice(0, RECENT));
  const mates = teammates.flatMap((l) => {
    const key = nameKey(l.player);
    if (l.team !== team || l.athlete_id === player.athlete_id || key === self)
      return [];
    const games = teamGames(l, team);
    const minutes = projectedMinutes(games, null);
    return minutes == null
      ? []
      : [{ key, minutes, pos: group(l.position), name: l.player, games: ids(games) }];
  });
  const absent = mates
    .filter((m) => out.has(m.key) && m.minutes >= absentMin)
    .map((m) => {
      let shared = 0;
      for (const id of recent) if (m.games.has(id)) shared++;
      return { ...m, vacated: recent.size ? (m.minutes * shared) / recent.size : 0 };
    })
    .filter((m) => m.vacated > 0)
    .sort((a, b) => b.vacated - a.vacated);
  if (!absent.length) return { base, minutes: base, out: [] };

  // Available rotation: not out, real minutes, and in at least one of his last five games, so a
  // teammate traded away or quietly not playing does not take minutes (Codex review, #334).
  const rotation = [
    { key: self, minutes: base, pos: group(player.position) },
    ...mates.filter(
      (m) =>
        !out.has(m.key) &&
        m.minutes >= ROTATION &&
        [...recent].some((id) => m.games.has(id)),
    ),
  ];
  const vacated = absent.reduce((s, a) => s + a.vacated, 0);
  const free = Math.max(
    0,
    TEAM_MINUTES - rotation.reduce((s, r) => s + r.minutes, 0),
  );
  const scale = (Math.min(vacated, free) / vacated) * share;
  let gain = 0;
  for (const a of absent) {
    const weight = (r: (typeof rotation)[number]) =>
      r.minutes * (a.pos && r.pos === a.pos ? SAME_POSITION : 1);
    const total = rotation.reduce((s, r) => s + weight(r), 0);
    if (total) gain += (a.vacated * scale * weight(rotation[0])) / total;
  }
  const minutes = Math.max(base, Math.min(MINUTES_CAP, base + gain));
  return {
    base,
    minutes: Math.round(minutes * 10) / 10,
    out: absent.map((a) => a.name),
  };
}

/**
 * Tonight's minutes for a player in a game at `tipoff`: his rest-aware baseline, then the teammates
 * the injury report has Out or Doubtful. The one entry point every prop surface uses.
 */
export function tonightAvailability(
  player: PlayerLine,
  lines: PlayerLine[],
  injuries: Injury[],
  tipoff: string,
): Availability | null {
  return availabilityAdjust(
    player,
    lines,
    outTonight(injuries, player.team),
    projectedMinutes(player.games, restDays(player.games[0]?.at, tipoff)),
  );
}

/**
 * One game, live (Mike, 2026-12-01: "let's get rid of going 30 places for one game"). ESPN's public
 * game summary, the same source the live score strip and prop sweats already read, turned into what
 * the game hub shows: score and clock, period scores, the team stat comparison, the box score, the
 * latest plays, and each player's numbers for the halftime reads.
 *
 * Pure: the route fetches, this parses. Anything malformed is left out, never guessed.
 */
import type { LiveSport } from "./live-scores";

export type HubSide = "away" | "home";

export type LiveTeamLine = {
  abbreviation: string;
  name: string;
  score: number | null;
  /** Points, goals or runs by period, as ESPN lists them (overtime included). */
  periods: (number | null)[];
};

export type TeamStatRow = {
  key: string;
  label: string;
  away: string;
  home: string;
};

export type BoxGroup = {
  /** ESPN's group name ("passing", "rushing", "forwards"…), or "players" for basketball. */
  name: string;
  title: string;
  columns: string[];
  rows: { player: string; values: string[] }[];
};

export type BoxTeam = {
  side: HubSide;
  abbreviation: string;
  groups: BoxGroup[];
};

/** One player's numbers so far, in the units the prop markets use. Missing means not recorded. */
export type PlayerNumbers = {
  name: string;
  side: HubSide;
  team: string;
  minutes?: number;
  points?: number;
  rebounds?: number;
  assists?: number;
  threes?: number;
  fouls?: number;
  passYds?: number;
  rushYds?: number;
  recYds?: number;
  receptions?: number;
  goals?: number;
  shots?: number;
};

export type LivePlay = {
  id?: string;
  period: number | null;
  clock: string | null;
  text: string;
  team: string | null;
  scoring: boolean;
};

export type LiveSummary = {
  /** Exact response event, verified by fetchGameSummary. */
  eventId?: string;
  /** HTTP source receipt time; not a provider correction or model timestamp. */
  sourceReceivedAt?: string;
  nflCredits?: import("./nfl-credit").CreditBox;
  sport: LiveSport;
  /** pre: not started, in: in progress (halftime included), post: final. */
  state: "pre" | "in" | "post";
  /** ESPN's short status: "Halftime", "0.0 - 3rd", "Final/OT". */
  detail: string;
  period: number | null;
  clock: string | null;
  halftime: boolean;
  away: LiveTeamLine;
  home: LiveTeamLine;
  /** Share of regulation still to play, 0 to 1 (overtime counts as 0). Null when unreadable. */
  remaining: number | null;
  teamStats: TeamStatRow[];
  box: BoxTeam[];
  players: PlayerNumbers[];
  /** Newest first. */
  plays: LivePlay[];
};

const obj = (v: unknown): Record<string, any> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, any>)
    : {};
const list = (v: unknown): Record<string, any>[] =>
  Array.isArray(v) ? v.map(obj) : [];
const str = (v: unknown) =>
  typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
const int = (v: unknown): number | null => {
  const s = str(v).trim();
  return /^-?\d+$/.test(s) ? Number(s) : null;
};
const num = (v: unknown): number | undefined => {
  const s = str(v).trim();
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : undefined;
};

/** Regulation periods and their length in seconds, by sport. */
export const REGULATION: Record<
  LiveSport,
  { periods: number; seconds: number }
> = {
  nba: { periods: 4, seconds: 12 * 60 },
  ncaab: { periods: 2, seconds: 20 * 60 },
  nfl: { periods: 4, seconds: 15 * 60 },
  nhl: { periods: 3, seconds: 20 * 60 },
};

/** "7:42" or "12.3" → seconds. */
export function clockSeconds(clock: string | null | undefined): number | null {
  const s = (clock || "").trim();
  const mm = s.match(/^(\d{1,2}):(\d{2})(?:\.\d+)?$/);
  if (mm) return Number(mm[1]) * 60 + Number(mm[2]);
  const ss = s.match(/^(\d{1,2})(?:\.(\d+))?$/);
  return ss ? Number(ss[1]) : null;
}

/** Share of regulation left. Halftime is exactly half; overtime and finals are 0; not started is 1. */
export function remainingShare(
  sport: LiveSport,
  state: LiveSummary["state"],
  period: number | null,
  clock: string | null,
  halftime: boolean,
): number | null {
  if (state === "pre") return 1;
  if (state === "post") return 0;
  if (halftime) return 0.5;
  const reg = REGULATION[sport];
  if (period == null || period < 1) return null;
  if (period > reg.periods) return 0;
  const left = clockSeconds(clock);
  if (left == null) return null;
  const total = reg.periods * reg.seconds;
  const share =
    (Math.min(left, reg.seconds) + (reg.periods - period) * reg.seconds) /
    total;
  return Math.round(Math.max(0, Math.min(1, share)) * 1000) / 1000;
}

const TEAM_STATS: Record<LiveSport, string[]> = {
  nba: [
    "fieldGoalsMade-fieldGoalsAttempted",
    "threePointFieldGoalsMade-threePointFieldGoalsAttempted",
    "freeThrowsMade-freeThrowsAttempted",
    "totalRebounds",
    "assists",
    "turnovers",
    "pointsInPaint",
    "fastBreakPoints",
    "largestLead",
  ],
  ncaab: [
    "fieldGoalsMade-fieldGoalsAttempted",
    "threePointFieldGoalsMade-threePointFieldGoalsAttempted",
    "freeThrowsMade-freeThrowsAttempted",
    "totalRebounds",
    "assists",
    "turnovers",
    "pointsInPaint",
    "largestLead",
  ],
  nfl: [
    "totalYards",
    "netPassingYards",
    "rushingYards",
    "firstDowns",
    "thirdDownEff",
    "totalOffensivePlays",
    "turnovers",
    "possessionTime",
  ],
  nhl: [],
};

const GROUP_TITLES: Record<string, string> = {
  passing: "Passing",
  rushing: "Rushing",
  receiving: "Receiving",
  forwards: "Forwards",
  defenses: "Defense",
  goalies: "Goalies",
  players: "Players",
};
/** Football groups the hub shows; the rest (returns, punting…) are noise for props. */
const NFL_GROUPS = new Set(["passing", "rushing", "receiving"]);

function parsePlayers(
  sport: LiveSport,
  data: Record<string, any>,
  sideOf: (id: string) => HubSide | null,
) {
  const box: BoxTeam[] = [];
  const players = new Map<string, PlayerNumbers>();
  for (const t of list(obj(data.boxscore).players)) {
    const side = sideOf(str(obj(t.team).id));
    if (!side) continue;
    const abbreviation = str(obj(t.team).abbreviation);
    const groups: BoxGroup[] = [];
    for (const g of list(t.statistics)) {
      const name = str(g.name) || "players";
      if (sport === "nfl" && !NFL_GROUPS.has(name)) continue;
      const columns: string[] = Array.isArray(g.labels)
        ? g.labels.map(str)
        : [];
      let keys: string[] = Array.isArray(g.keys) ? g.keys.map(str) : [];
      // ESPN lists a passer's adjusted QBR key without a column or value; the rest line up.
      if (keys.length !== columns.length)
        keys = keys.filter((k) => k !== "adjQBR");
      if (!columns.length || keys.length !== columns.length) continue;
      const rows: BoxGroup["rows"] = [];
      for (const a of list(g.athletes)) {
        const player = str(obj(a.athlete).displayName);
        const stats: string[] = Array.isArray(a.stats) ? a.stats.map(str) : [];
        if (!player || a.didNotPlay || stats.length !== keys.length) continue;
        rows.push({ player, values: stats });
        const at = (k: string) => {
          const i = keys.indexOf(k);
          return i < 0 ? undefined : num(stats[i]);
        };
        const p = players.get(player) || {
          name: player,
          side,
          team: abbreviation,
        };
        const set = (field: keyof PlayerNumbers, v: number | undefined) => {
          if (v !== undefined) (p as Record<string, unknown>)[field] = v;
        };
        if (sport === "nba" || sport === "ncaab") {
          set("minutes", at("minutes"));
          set("points", at("points"));
          set("rebounds", at("rebounds"));
          set("assists", at("assists"));
          set("fouls", at("fouls"));
          const three =
            stats[
              keys.indexOf(
                "threePointFieldGoalsMade-threePointFieldGoalsAttempted",
              )
            ];
          set("threes", num((three || "").split("-")[0]));
        } else if (sport === "nfl") {
          if (name === "passing") set("passYds", at("passingYards"));
          if (name === "rushing") set("rushYds", at("rushingYards"));
          if (name === "receiving") {
            set("recYds", at("receivingYards"));
            set("receptions", at("receptions"));
          }
        } else if (sport === "nhl" && name !== "goalies") {
          set("goals", at("goals"));
          set("assists", at("assists"));
          set("shots", at("shotsTotal") ?? at("shots"));
          if (p.goals !== undefined && p.assists !== undefined)
            p.points = p.goals + p.assists;
        }
        players.set(player, p);
      }
      if (rows.length)
        groups.push({ name, title: GROUP_TITLES[name] || name, columns, rows });
    }
    box.push({ side, abbreviation, groups });
  }
  box.sort((a, b) => (a.side === b.side ? 0 : a.side === "away" ? -1 : 1));
  return { box, players: [...players.values()] };
}

function parsePlays(
  data: Record<string, any>,
  abbrOf: (id: string) => string | null,
): LivePlay[] {
  const plays: LivePlay[] = [];
  const push = (p: Record<string, any>, team: string | null) => {
    const text = str(p.text).trim();
    if (!text) return;
    const id = str(p.id).trim();
    plays.push({
      ...(id ? { id } : {}),
      period: int(obj(p.period).number),
      clock: str(obj(p.clock).displayValue) || null,
      text,
      team,
      scoring: p.scoringPlay === true,
    });
  };
  if (Array.isArray(data.plays)) {
    for (const p of list(data.plays)) push(p, abbrOf(str(obj(p.team).id)));
  } else {
    const drives = obj(data.drives);
    const all = [...list(drives.previous)];
    if (drives.current) all.push(obj(drives.current));
    for (const d of all) {
      const team = str(obj(d.team).abbreviation) || null;
      for (const p of list(d.plays)) push(p, team);
    }
  }
  const seen = new Set<string>();
  return plays
    .reverse()
    .filter((play) => !play.id || (!seen.has(play.id) && seen.add(play.id)))
    .slice(0, 15);
}

/** ESPN summary → the hub's live view. Null when the header is unreadable. */
export function parseGameSummary(
  sport: LiveSport,
  data: unknown,
): LiveSummary | null {
  const d = obj(data);
  const comp = obj(list(obj(d.header).competitions)[0]);
  const status = obj(comp.status);
  const type = obj(status.type);
  const state =
    type.state === "in" || type.state === "post"
      ? type.state
      : type.state === "pre"
        ? "pre"
        : null;
  if (
    !state ||
    (state === "post" &&
      (type.completed !== true || !/^STATUS_FINAL(?:_|$)/.test(str(type.name))))
  )
    return null;
  const sides = new Map<string, HubSide>();
  const lines: Partial<Record<HubSide, LiveTeamLine>> = {};
  for (const c of list(comp.competitors)) {
    const side =
      c.homeAway === "home" ? "home" : c.homeAway === "away" ? "away" : null;
    if (!side) continue;
    const team = obj(c.team);
    sides.set(str(team.id), side);
    lines[side] = {
      abbreviation: str(team.abbreviation),
      name: str(team.displayName),
      score: int(c.score),
      periods: list(c.linescores).map((l) => int(l.displayValue)),
    };
  }
  if (
    !lines.away ||
    !lines.home ||
    !lines.away.name ||
    !lines.home.name ||
    (state === "post" &&
      [lines.away.score, lines.home.score].some(
        (score) => score == null || score < 0,
      ))
  )
    return null;
  const period = int(status.period);
  const clock = str(status.displayClock) || null;
  const halftime = type.name === "STATUS_HALFTIME";
  // Team stats, matched by key; basketball and football pick the props-relevant ones.
  const teams = list(obj(d.boxscore).teams);
  const statOf = (side: HubSide) => {
    const t = teams.find((x) => sides.get(str(obj(x.team).id)) === side);
    const m = new Map<string, { label: string; value: string }>();
    for (const s of list(t?.statistics))
      if (!m.has(str(s.name)))
        m.set(str(s.name), { label: str(s.label), value: str(s.displayValue) });
    return m;
  };
  const a = statOf("away"),
    h = statOf("home");
  const wanted = TEAM_STATS[sport].length
    ? TEAM_STATS[sport]
    : [...a.keys()].slice(0, 8);
  const teamStats: TeamStatRow[] = wanted.flatMap((key) => {
    const x = a.get(key),
      y = h.get(key);
    return x && y
      ? [{ key, label: x.label || y.label, away: x.value, home: y.value }]
      : [];
  });
  const { box, players } = parsePlayers(
    sport,
    d,
    (id) => sides.get(id) || null,
  );
  return {
    sport,
    state,
    detail: str(type.shortDetail) || str(type.detail),
    period,
    clock,
    halftime,
    away: lines.away,
    home: lines.home,
    remaining: remainingShare(sport, state, period, clock, halftime),
    teamStats,
    box,
    players,
    plays: parsePlays(d, (id) => {
      const side = sides.get(id);
      return side ? lines[side]!.abbreviation : null;
    }),
  };
}

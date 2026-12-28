import { competitions, type Competition } from "./soccer-competitions";

/**
 * One soccer match as ESPN's public summary reports it: score, goals and cards in order, and the
 * team stat lines. Every field is ESPN's reported value; nothing here is derived or projected.
 */
export type MatchSide = {
  name: string;
  abbreviation: string | null;
  /** ESPN's team ID (digits only), the identity the desk and matchday use for this club. */
  espnId: string | null;
  logo: string | null;
  score: number | null;
};
export type MatchEvent = {
  minute: string;
  kind: "goal" | "own-goal" | "penalty" | "red-card" | "yellow-card";
  side: "home" | "away" | null;
  player: string | null;
  assist: string | null;
};
export type SoccerMeeting = {
  event: string;
  kickoff: string;
  competition: string | null;
  home: { name: string; score: number };
  away: { name: string; score: number };
  finish: string | null;
};
export type SoccerMatchPage = {
  league: Competition;
  event: string;
  state: "upcoming" | "live" | "final";
  status: string;
  kickoff: string | null;
  venue: string | null;
  home: MatchSide;
  away: MatchSide;
  events: MatchEvent[];
  meetings: SoccerMeeting[];
  stats: { label: string; home: string; away: string }[];
  retrieved_at: string;
};

export const soccerLeague = (id: string) =>
  competitions.find(([c]) => c === id)?.[0] ?? null;
export const soccerEventId = (id: string) =>
  /^\d{6,12}$/.test(id) ? id : null;
export const soccerMatchHref = (league: Competition, event: string) =>
  soccerEventId(event)
    ? `/soccer/matches/${league}/${encodeURIComponent(event)}`
    : null;

// ESPN stat labels in the order a match page reads them, with the label shown.
const STATS: [string, string][] = [
  ["Possession", "Possession %"],
  ["SHOTS", "Shots"],
  ["ON GOAL", "On target"],
  ["Corner Kicks", "Corners"],
  ["Fouls", "Fouls"],
  ["Offsides", "Offsides"],
  ["Saves", "Saves"],
  ["Yellow Cards", "Yellow cards"],
  ["Red Cards", "Red cards"],
];

type Raw = {
  header?: {
    id?: string;
    competitions?: {
      id?: string;
      date?: string;
      status?: {
        type?: { state?: string; description?: string; detail?: string };
      };
      competitors?: {
        homeAway?: string;
        score?: string;
        team?: {
          id?: string;
          displayName?: string;
          abbreviation?: string;
          logos?: { href?: string }[];
          logo?: string;
        };
      }[];
    }[];
  };
  seasonseries?: unknown;
  gameInfo?: { venue?: { fullName?: string } };
  keyEvents?: {
    type?: { type?: string };
    clock?: { displayValue?: string };
    team?: { id?: string };
    participants?: { athlete?: { displayName?: string } }[];
  }[];
  boxscore?: {
    teams?: {
      team?: { id?: string };
      statistics?: { label?: string; displayValue?: string }[];
    }[];
  };
};

// ESPN types a goal by how it was scored (goal, goal---header, goal---free-kick, ...).
const kindOf = (t: string): MatchEvent["kind"] | undefined =>
  kinds[t] ?? (t.startsWith("goal") ? "goal" : undefined);
const kinds: Record<string, MatchEvent["kind"]> = {
  "penalty---scored": "penalty",
  "own-goal": "own-goal",
  "red-card": "red-card",
  "yellow-card": "yellow-card",
};

const record = (value: unknown) =>
  value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
const safeText = (value: unknown) =>
  typeof value === "string" && value.trim() && value.length <= 120
    ? value.trim()
    : null;
const numericScore = (value: unknown) =>
  typeof value === "string" && /^\d{1,2}$/.test(value) ? Number(value) : null;

function previousMeetings(
  series: unknown,
  event: string,
  homeId: string | undefined,
  awayId: string | undefined,
  kickoff: string | undefined,
  retrievedAt: string,
): SoccerMeeting[] {
  if (!Array.isArray(series) || !homeId || !awayId || homeId === awayId)
    return [];
  const cutoff = Math.min(Date.parse(kickoff ?? ""), Date.parse(retrievedAt));
  if (!Number.isFinite(cutoff)) return [];
  const byId = new Map<string, SoccerMeeting>();
  for (const group of series.map(record)) {
    if (group?.type !== "head-to-head" || !Array.isArray(group.events))
      continue;
    for (const row of group.events.map(record)) {
      const id = typeof row?.id === "string" ? soccerEventId(row.id) : null;
      const date = typeof row?.date === "string" ? Date.parse(row.date) : NaN;
      const status = record(row?.statusType);
      if (
        !row ||
        !id ||
        id === event ||
        byId.has(id) ||
        row.timeValid === false ||
        !Number.isFinite(date) ||
        date >= cutoff ||
        row.status !== "post" ||
        status?.state !== "post" ||
        status.completed !== true ||
        !Array.isArray(row.competitors) ||
        row.competitors.length !== 2
      )
        continue;
      const finish =
        status.name === "STATUS_FULL_TIME" || status.name === "STATUS_FINAL"
          ? null
          : status.name === "STATUS_FINAL_AET"
            ? "After extra time"
            : status.name === "STATUS_FINAL_PEN"
              ? "Decided on penalties"
              : undefined;
      if (finish === undefined) continue;
      const clubs = row.competitors.map(record);
      const side = (position: "home" | "away") => {
        const club = clubs.find((c) => c?.homeAway === position);
        const team = record(club?.team);
        const id = team?.id,
          name = safeText(team?.displayName);
        const score = numericScore(club?.score);
        return (id === homeId || id === awayId) && name && score !== null
          ? { id, name, score }
          : null;
      };
      const home = side("home"),
        away = side("away");
      if (!home || !away || home.id === away.id) continue;
      byId.set(id, {
        event: id,
        kickoff: new Date(date).toISOString(),
        competition: safeText(row.competitionName),
        home: { name: home.name, score: home.score },
        away: { name: away.name, score: away.score },
        finish,
      });
    }
  }
  return [...byId.values()]
    .sort((a, b) => b.kickoff.localeCompare(a.kickoff))
    .slice(0, 5);
}

export function parseSoccerMatch(
  raw: Raw,
  league: Competition,
  event: string,
  retrievedAt: string,
): SoccerMatchPage | null {
  const c = raw.header?.competitions?.[0];
  const sides = c?.competitors ?? [];
  const home = sides.find((s) => s.homeAway === "home");
  const away = sides.find((s) => s.homeAway === "away");
  if (
    !c ||
    !home?.team?.displayName ||
    !away?.team?.displayName ||
    (raw.header?.id != null && raw.header.id !== event) ||
    (c.id != null && c.id !== event)
  )
    return null;
  const state =
    c.status?.type?.state === "post"
      ? "final"
      : c.status?.type?.state === "in"
        ? "live"
        : "upcoming";
  const side = (
    t?: {
      id?: string;
      displayName?: string;
      abbreviation?: string;
      logos?: { href?: string }[];
      logo?: string;
    },
    score?: string,
  ): MatchSide => ({
    name: t?.displayName ?? "",
    abbreviation: t?.abbreviation ?? null,
    espnId: /^\d{1,9}$/.test(t?.id ?? "") ? t!.id! : null,
    logo: t?.logos?.[0]?.href ?? t?.logo ?? null,
    score:
      state !== "upcoming" && score != null && /^\d+$/.test(score)
        ? Number(score)
        : null,
  });
  const sideOf = (id?: string) =>
    id && id === home.team?.id
      ? "home"
      : id && id === away.team?.id
        ? "away"
        : null;
  const events: MatchEvent[] = [];
  for (const k of raw.keyEvents ?? []) {
    const kind = kindOf(k.type?.type ?? "");
    if (!kind) continue;
    const names = (k.participants ?? []).map(
      (p) => p.athlete?.displayName ?? null,
    );
    events.push({
      minute: k.clock?.displayValue ?? "",
      kind,
      side: sideOf(k.team?.id),
      player: names[0] ?? null,
      assist: kind === "goal" ? (names[1] ?? null) : null,
    });
  }
  const teams = raw.boxscore?.teams ?? [];
  const statsOf = (id?: string) =>
    new Map(
      (teams.find((t) => t.team?.id && t.team.id === id)?.statistics ?? []).map(
        (s) => [s.label ?? "", s.displayValue ?? ""],
      ),
    );
  const hs = statsOf(home.team.id),
    as = statsOf(away.team.id);
  const stats = STATS.flatMap(([key, label]) =>
    hs.get(key) && as.get(key)
      ? [{ label, home: hs.get(key)!, away: as.get(key)! }]
      : [],
  );
  return {
    league,
    event,
    state,
    status: c.status?.type?.description ?? c.status?.type?.detail ?? "",
    kickoff: c.date ?? null,
    venue: raw.gameInfo?.venue?.fullName ?? null,
    home: side(home.team, home.score),
    away: side(away.team, away.score),
    events,
    meetings: previousMeetings(
      raw.seasonseries,
      event,
      home.team.id,
      away.team.id,
      c.date,
      retrievedAt,
    ),
    stats: state === "upcoming" ? [] : stats,
    retrieved_at: retrievedAt,
  };
}

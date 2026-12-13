import { competitions, type Competition } from "./soccer-competitions";

/**
 * One soccer match as ESPN's public summary reports it: score, goals and cards in order, and the
 * team stat lines. Every field is ESPN's reported value; nothing here is derived or projected.
 */
export type MatchSide = {
  name: string;
  abbreviation: string | null;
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
    competitions?: {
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
  if (!c || !home?.team?.displayName || !away?.team?.displayName) return null;
  const state =
    c.status?.type?.state === "post"
      ? "final"
      : c.status?.type?.state === "in"
        ? "live"
        : "upcoming";
  const side = (
    t?: {
      displayName?: string;
      abbreviation?: string;
      logos?: { href?: string }[];
      logo?: string;
    },
    score?: string,
  ): MatchSide => ({
    name: t?.displayName ?? "",
    abbreviation: t?.abbreviation ?? null,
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
    stats: state === "upcoming" ? [] : stats,
    retrieved_at: retrievedAt,
  };
}

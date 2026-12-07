// ESPN NBA game summary -> the payload public.record_nba_result checks and records. Parsing only:
// the database decides whether a box score adds up and when a final is confirmed.
type StatusType = { name?: string; completed?: boolean; detail?: string; shortDetail?: string };
export type Summary = {
  header?: {
    id?: string | number;
    competitions?: {
      status?: { type?: StatusType };
      competitors?: { homeAway: string; score?: string; team?: { displayName?: string }; linescores?: unknown[] }[];
    }[];
  };
  boxscore?: {
    players?: {
      team?: { displayName?: string };
      statistics?: {
        keys?: string[];
        totals?: string[];
        athletes?: { athlete?: { id?: string; displayName?: string; position?: { abbreviation?: string } }; stats?: string[]; didNotPlay?: boolean; starter?: boolean }[];
      }[];
    }[];
  };
  plays?: Play[];
};
type Play = {
  period?: { number?: number };
  type?: { text?: string };
  text?: string;
  scoringPlay?: boolean;
  shootingPlay?: boolean;
  scoreValue?: number;
  participants?: { athlete?: { id?: string } }[];
};
export type Game = { provider_id: string; away_team: string; home_team: string };

/** Same spelling rule as nba-sync: games are stored under The Odds API's team names. */
const ALIASES: Record<string, string> = { "LA Clippers": "Los Angeles Clippers" };
export const canonicalTeam = (name: string) => ALIASES[name?.trim()] || name?.trim();
export const boxscoreUrl = (id: string) => `https://www.espn.com/nba/boxscore/_/gameId/${id}`;
export const summaryUrl = (id: string) =>
  `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${id}`;

const count = (v: string | undefined) => (/^\d+$/.test(v ?? "") ? Number(v) : NaN);
const made = (v: string | undefined) => count((v ?? "").split("-")[0]);
const attempted = (v: string | undefined) => count((v ?? "").split("-")[1]);
const STATS = ["points", "rebounds", "assists", "steals", "blocks", "turnovers"] as const;
const THREES = "threePointFieldGoalsMade-threePointFieldGoalsAttempted";
// Field goals and free throws feed usage only; a summary without them still records its box score.
const FIELD_GOALS = "fieldGoalsMade-fieldGoalsAttempted";
const FREE_THROWS = "freeThrowsMade-freeThrowsAttempted";

/** Made and attempted field goals and free throws, or nulls when the column is absent or unreadable. */
function shooting(played: boolean, fg: string | undefined, ft: string | undefined) {
  if (!played) return { fgm: 0, fga: 0, ftm: 0, fta: 0 };
  const v = { fgm: made(fg), fga: attempted(fg), ftm: made(ft), fta: attempted(ft) };
  return Object.values(v).every(Number.isFinite) ? v : { fgm: null, fga: null, ftm: null, fta: null };
}

export function resultPayload(data: Summary, game: Game, sourceHash: string) {
  if (data.header?.id != null && String(data.header.id) !== game.provider_id)
    return "NBA provider event mismatch";
  const comp = data.header?.competitions?.[0];
  const status = comp?.status?.type;
  const base = { provider_id: game.provider_id, status: status?.name ?? null };
  if (status?.completed !== true || status?.name !== "STATUS_FINAL") return { ...base, completed: false as const };

  const sides: Record<string, "away" | "home"> = { [game.away_team]: "away", [game.home_team]: "home" };
  const teams: Record<string, { team: string; score: number; rebounds?: number; assists?: number; threes?: number }> = {};
  for (const c of comp?.competitors || []) {
    if (c.homeAway !== "away" && c.homeAway !== "home") continue;
    teams[c.homeAway] = { team: canonicalTeam(c.team?.displayName || ""), score: count(c.score) };
  }
  const overtime =
    /OT/.test(status.detail || status.shortDetail || "") ||
    (comp?.competitors || []).some((c) => (c.linescores?.length || 0) > 4);

  const players = [];
  for (const t of data.boxscore?.players || []) {
    const side = sides[canonicalTeam(t.team?.displayName || "")];
    const s = t.statistics?.[0];
    if (!side || !s?.keys) return `Box score team ${t.team?.displayName ?? "?"} is not in this game`;
    const at = (k: string) => s.keys!.indexOf(k);
    if ([...STATS, "minutes", THREES].some((k) => at(k) < 0)) return "Box score is missing a stat column";
    const totals = s.totals || [];
    teams[side] = { ...teams[side], rebounds: count(totals[at("rebounds")]), assists: count(totals[at("assists")]), threes: made(totals[at(THREES)]) };
    for (const a of s.athletes || []) {
      const played = a.didNotPlay !== true && (a.stats?.length || 0) > 0;
      const st = a.stats || [];
      const row = {
        athlete_id: a.athlete?.id ?? "",
        player: a.athlete?.displayName ?? "",
        side,
        played,
        starter: a.starter === true,
        position: /^[A-Z]{1,3}$/.test(a.athlete?.position?.abbreviation || "") ? a.athlete!.position!.abbreviation! : null,
        minutes: played ? (Number.isFinite(count(st[at("minutes")])) ? count(st[at("minutes")]) : null) : null,
        threes: played ? made(st[at(THREES)]) : 0,
        three_attempts: played ? attempted(st[at(THREES)]) : 0,
        ...shooting(played, at(FIELD_GOALS) < 0 ? undefined : st[at(FIELD_GOALS)], at(FREE_THROWS) < 0 ? undefined : st[at(FREE_THROWS)]),
        ...Object.fromEntries(STATS.map((k) => [k, played ? count(st[at(k)]) : 0])),
      };
      if ([row.threes, row.three_attempts, ...STATS.map((k) => (row as Record<string, unknown>)[k])].some((v) => !Number.isFinite(v)))
        return `Unreadable stat line for ${row.player || "a player"}`;
      if (row.three_attempts < row.threes) return `More threes made than attempted for ${row.player || "a player"}`;
      players.push(row);
    }
  }
  if (!teams.away || !teams.home) return "Summary is missing a team";
  return {
    ...base,
    completed: true as const,
    overtime,
    source_url: boxscoreUrl(game.provider_id),
    source_hash: sourceHash,
    away: teams.away,
    home: teams.home,
    players,
  };
}

export type PeriodLine = { period: number; points: number; rebounds: number; assists: number };

/**
 * Per-period points, rebounds and assists for every box-score player, from the summary's
 * play-by-play: a made shot credits its shooter with its value, and a made field goal's second
 * participant with an assist (never a free throw's); a rebound credits its player (team
 * rebounds name nobody and count for no one). Players who did not play get nothing. The database
 * records it only if each player's periods add up to his recorded box score.
 */
export function periodPayload(data: Summary, game: Game) {
  if (data.header?.id != null && String(data.header.id) !== game.provider_id)
    return "NBA provider event mismatch";
  const status = data.header?.competitions?.[0]?.status?.type;
  if (status?.completed !== true || status?.name !== "STATUS_FINAL")
    return { provider_id: game.provider_id, completed: false as const };
  const plays = Array.isArray(data.plays) ? data.plays : [];
  if (!plays.length) return "Summary has no play-by-play";
  let periods = 4;
  for (const p of plays) {
    const n = p.period?.number;
    if (!Number.isInteger(n) || n! < 1 || n! > 10) return "Play with an unreadable period";
    periods = Math.max(periods, n!);
  }
  const lines = new Map<string, PeriodLine[]>();
  const played = new Set<string>();
  for (const t of data.boxscore?.players || [])
    for (const a of t.statistics?.[0]?.athletes || []) {
      const id = a.athlete?.id;
      if (!id) continue;
      if (a.didNotPlay !== true && (a.stats?.length || 0) > 0) played.add(id);
      lines.set(
        id,
        Array.from({ length: periods }, (_, i) => ({ period: i + 1, points: 0, rebounds: 0, assists: 0 })),
      );
    }
  if (!lines.size) return "Summary has no box score players";
  const credit = (id: string | undefined, period: number, k: "points" | "rebounds" | "assists", v: number) => {
    const line = id ? lines.get(id) : undefined;
    if (line) line[period - 1][k] += v;
  };
  for (const p of plays) {
    const period = p.period!.number!;
    const who = p.participants || [];
    const kind = p.type?.text || "";
    if (p.scoringPlay === true && p.shootingPlay === true) {
      const value = Number.isInteger(p.scoreValue) ? p.scoreValue! : 0;
      credit(who[0]?.athlete?.id, period, "points", value);
      // ESPN lists the passer second on an assisted field goal; the text sometimes leaves "assists" out.
      if (!/free throw/i.test(kind)) credit(who[1]?.athlete?.id, period, "assists", 1);
    } else if (/rebound/i.test(kind)) {
      credit(who[0]?.athlete?.id, period, "rebounds", 1);
    }
  }
  return {
    provider_id: game.provider_id,
    completed: true as const,
    periods,
    players: [...lines].map(([athlete_id, ps]) => ({ athlete_id, periods: played.has(athlete_id) ? ps : [] })),
  };
}

const HOUR = 3600000;
/** Games to read this run: past tip by 2 hours and within 4 days until recorded; recorded or
 *  conflicting games are re-read every 6 hours for 3 days to catch provider corrections. */
export function dueGames<G extends { id: string; tipoff: string }>(
  games: G[],
  progress: Map<string, { status: string; checked_at: string }>,
  now: number,
  limit = 20,
) {
  return games
    .filter((g) => {
      const tip = Date.parse(g.tipoff);
      if (!(tip <= now - 2 * HOUR && tip > now - 4 * 24 * HOUR)) return false;
      const p = progress.get(g.id);
      if (!p) return true;
      const since = now - Date.parse(p.checked_at);
      if (p.status === "FINAL" || p.status === "CONFLICT") return tip > now - 3 * 24 * HOUR && since >= 6 * HOUR;
      if (p.status === "NO_RESULT") return since >= 6 * HOUR;
      return true;
    })
    .sort((a, b) => Date.parse(progress.get(a.id)?.checked_at || "1970-01-01") - Date.parse(progress.get(b.id)?.checked_at || "1970-01-01"))
    .slice(0, limit);
}

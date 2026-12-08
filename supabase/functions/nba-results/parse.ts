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
    teams?: { team?: { displayName?: string }; statistics?: { name?: string; displayValue?: string }[] }[];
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
  sequenceNumber?: string | number;
  clock?: { displayValue?: string };
  coordinate?: { x?: number; y?: number };
  pointsAttempted?: number;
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

export type Shot = { seq: number; athlete_id: string; period: number; x: number | null; y: number | null; made: boolean; three: boolean };
export type OnOff = { athlete_id: string; seconds: number; team_pts: number; opp_pts: number };
export type TeamBox = { side: "away" | "home"; fga: number; fta: number; oreb: number; tov: number };

const periodSeconds = (n: number) => (n <= 4 ? 720 : 300);
/** Seconds left on a period clock: "10:48", "0:07" or "45.3"; NaN when unreadable. */
export function clockSeconds(v: string | undefined) {
  const m = /^(\d{1,2}):(\d{2})(?:\.\d+)?$/.exec(v ?? "");
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  return /^\d{1,2}(\.\d+)?$/.test(v ?? "") ? Math.floor(Number(v)) : NaN;
}

/** Every field goal attempt with its court spot (ESPN half-court feet; null when ESPN has none). */
function shotsOf(plays: Play[]): Shot[] | string {
  const out: Shot[] = [];
  for (const p of plays) {
    if (p.shootingPlay !== true || /free throw/i.test(p.type?.text || "")) continue;
    // A missed end-of-period heave is not a field goal attempt in the box score.
    if (p.scoringPlay !== true && /\bheave\b/i.test(p.text || "")) continue;
    const seq = Number(p.sequenceNumber);
    const id = p.participants?.[0]?.athlete?.id;
    if (!Number.isInteger(seq) || seq < 0 || !id) return "Shot without a sequence or shooter";
    if (p.pointsAttempted !== 2 && p.pointsAttempted !== 3) return "Shot with an unreadable value";
    const x = p.coordinate?.x, y = p.coordinate?.y;
    const spot = Number.isInteger(x) && Number.isInteger(y) && x! >= 0 && x! <= 50 && y! >= 0 && y! <= 94;
    out.push({ seq, athlete_id: id, period: p.period!.number!, x: spot ? x! : null, y: spot ? y! : null, made: p.scoringPlay === true, three: p.pointsAttempted === 3 });
  }
  return out;
}

/**
 * Seconds on court and points scored for and against while on, from starters and substitutions.
 * Period 1 opens with the box score's starters; a later period opens with whoever acts in it before
 * being subbed in (or, for one missing player, the only one left from the previous period's close).
 * Null when any period cannot be opened with five a side; the database also checks each player's
 * seconds against his box-score minutes.
 */
function onOffOf(plays: Play[], periods: number, sideOf: Map<string, "away" | "home">, starters: Set<string>): OnOff[] | null {
  const acc = new Map<string, OnOff>();
  for (const id of sideOf.keys()) acc.set(id, { athlete_id: id, seconds: 0, team_pts: 0, opp_pts: 0 });
  const isSub = (p: Play) => /substitution/i.test(p.type?.text || "");
  const ignore = (p: Play) => /technical|ejection|challenge|timeout|delay|jump ball/i.test(p.type?.text || "");
  let on = new Set<string>(starters);
  for (let n = 1; n <= periods; n++) {
    const inPeriod = plays.filter((p) => p.period?.number === n);
    if (n > 1) {
      const open = new Set<string>(), entered = new Set<string>();
      for (const p of inPeriod) {
        if (ignore(p)) continue;
        const who = (p.participants || []).map((x) => x.athlete?.id).filter((x): x is string => !!x && sideOf.has(x));
        if (isSub(p)) {
          const [inn, out] = who;
          if (out && !entered.has(out)) open.add(out);
          if (inn) entered.add(inn);
        } else for (const id of who) if (!entered.has(id)) open.add(id);
      }
      for (const side of ["away", "home"] as const) {
        const mine = [...open].filter((id) => sideOf.get(id) === side);
        if (mine.length === 4) {
          const left = [...on].filter((id) => sideOf.get(id) === side && !open.has(id) && !entered.has(id));
          if (left.length === 1) open.add(left[0]);
        }
      }
      on = open;
    }
    for (const side of ["away", "home"] as const) if ([...on].filter((id) => sideOf.get(id) === side).length !== 5) return null;
    let at = periodSeconds(n);
    const tick = (left: number) => {
      if (!Number.isFinite(left) || left > at) return;
      for (const id of on) acc.get(id)!.seconds += at - left;
      at = left;
    };
    for (const p of inPeriod) {
      tick(clockSeconds(p.clock?.displayValue));
      if (isSub(p)) {
        const [inn, out] = (p.participants || []).map((x) => x.athlete?.id);
        if (!inn || !out || !sideOf.has(inn) || !on.has(out) || on.has(inn)) return null;
        on.delete(out);
        on.add(inn);
      } else if (p.scoringPlay === true && Number.isInteger(p.scoreValue) && p.scoreValue! > 0) {
        const side = sideOf.get(p.participants?.[0]?.athlete?.id || "");
        if (!side) return null;
        for (const id of on) {
          const a = acc.get(id)!;
          if (sideOf.get(id) === side) a.team_pts += p.scoreValue!;
          else a.opp_pts += p.scoreValue!;
        }
      }
    }
    tick(0);
  }
  return [...acc.values()];
}

/**
 * Shot chart, on/off and team possessions inputs for a final game. Each part is null when it cannot
 * be read; the database checks shots against the box score's makes and attempts, on/off against
 * minutes and scores, and team totals against the players' shooting.
 */
export function detailPayload(data: Summary, game: Game) {
  if (data.header?.id != null && String(data.header.id) !== game.provider_id) return "NBA provider event mismatch";
  const status = data.header?.competitions?.[0]?.status?.type;
  if (status?.completed !== true || status?.name !== "STATUS_FINAL") return { provider_id: game.provider_id, completed: false as const };
  const plays = Array.isArray(data.plays) ? data.plays : [];
  if (!plays.length) return "Summary has no play-by-play";
  let periods = 4;
  for (const p of plays) {
    const n = p.period?.number;
    if (!Number.isInteger(n) || n! < 1 || n! > 10) return "Play with an unreadable period";
    periods = Math.max(periods, n!);
  }
  const sides: Record<string, "away" | "home"> = { [game.away_team]: "away", [game.home_team]: "home" };
  const sideOf = new Map<string, "away" | "home">();
  const starters = new Set<string>();
  for (const t of data.boxscore?.players || []) {
    const side = sides[canonicalTeam(t.team?.displayName || "")];
    if (!side) return `Box score team ${t.team?.displayName ?? "?"} is not in this game`;
    for (const a of t.statistics?.[0]?.athletes || []) {
      const id = a.athlete?.id;
      if (!id) continue;
      sideOf.set(id, side);
      if (a.starter === true) starters.add(id);
    }
  }
  const shots = shotsOf(plays);
  let teams: TeamBox[] | null = [];
  for (const t of data.boxscore?.teams || []) {
    const side = sides[canonicalTeam(t.team?.displayName || "")];
    const stat = (k: string) => t.statistics?.find((s) => s.name === k)?.displayValue;
    const row = { side: side!, fga: attempted(stat(FIELD_GOALS)), fta: attempted(stat(FREE_THROWS)), oreb: count(stat("offensiveRebounds")), tov: count(stat("totalTurnovers")) };
    if (!side || ![row.fga, row.fta, row.oreb, row.tov].every(Number.isFinite)) { teams = null; break; }
    teams.push(row);
  }
  if (teams && teams.length !== 2) teams = null;
  return {
    provider_id: game.provider_id,
    completed: true as const,
    periods,
    shots: typeof shots === "string" ? null : shots,
    onoff: onOffOf(plays, periods, sideOf, starters),
    teams,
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

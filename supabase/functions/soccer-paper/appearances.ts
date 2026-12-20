// Final league summaries only (EPL by default). Never infer a zero from a missing box score.
export type Appearance = {
  id: string;
  /** ESPN display name: competitions match prop names to players by it (no static roster). */
  name?: string;
  club: string;
  start: boolean;
  goals: number | null;
  assists: number | null;
  shots: number | null;
  minutes: number | null;
  estimated: boolean;
};
type Player = {
  athlete?: { id?: string; displayName?: string };
  starter?: boolean;
  subbedIn?: boolean;
  subbedOut?: boolean;
  stats?: { name: string; value: number }[];
  plays?: { substitution?: boolean; clock?: { displayValue: string } }[];
};
type Summary = {
  header?: {
    league?: { slug: string };
    competitions?: {
      id: string;
      date: string;
      status?: { type?: { completed: boolean; name: string } };
      competitors?: {
        homeAway: string;
        team: { id: string; displayName: string };
        score: string;
      }[];
    }[];
  };
  rosters?: { team: { id: string }; homeAway: string; roster: Player[] }[];
};
function stat(p: Player, name: string) {
  const rows = p.stats?.filter((s) => s.name === name);
  const n = rows?.[0]?.value;
  return rows?.length === 1 &&
    typeof n === "number" &&
    Number.isInteger(n) &&
    n >= 0
    ? n
    : null;
}
function minutes(p: Player) {
  const n = stat(p, "minutesPlayed");
  if (n !== null && n <= 120) return { minutes: n, estimated: false };
  const unknown = { minutes: null, estimated: false };
  if (stat(p, "redCards") !== 0 || typeof p.subbedOut !== "boolean")
    return unknown;
  const subs = (p.plays ?? []).filter((e) => e.substitution);
  if (p.starter && !p.subbedOut && !subs.length)
    return { minutes: 90, estimated: true };
  if (subs.length !== 1 || (!p.starter && p.subbedOut)) return unknown;
  const clock = subs[0].clock?.displayValue?.match(/^(\d{1,2})(?:\+\d+)?['’]$/);
  if (!clock || +clock[1] > 90) return unknown;
  return {
    minutes: p.starter ? +clock[1] : 90 - Number(clock[1]),
    estimated: true,
  };
}
export function appearances(raw: Summary, event: string, league = "eng.1") {
  const c = raw.header?.competitions?.[0];
  if (
    raw.header?.league?.slug !== league ||
    !/^\d{6,12}$/.test(event) ||
    c?.id !== event ||
    !c.status?.type?.completed ||
    c.status.type.name !== "STATUS_FULL_TIME" ||
    !Number.isFinite(Date.parse(c.date)) ||
    raw.rosters?.length !== 2 ||
    c.competitors?.length !== 2
  )
    return null;
  const players: Appearance[] = [];
  const ids = new Set<string>();
  const teams: NonNullable<typeof c.competitors> = [];
  const totals: { goals: number; own: number }[] = [];
  for (const side of ["home", "away"]) {
    const r = raw.rosters.find((x) => x.homeAway === side),
      t = c.competitors.find((x) => x.homeAway === side);
    if (
      !r ||
      !t ||
      !/^\d+$/.test(r.team?.id) ||
      r.team.id !== t.team?.id ||
      !/^\d+$/.test(t.score) ||
      !t.team.displayName ||
      // Lower-tier cup ties can come without lineups: unverified, never a crash (a crash is
      // retried as if it were network trouble, every run).
      !Array.isArray(r.roster) ||
      r.roster.filter((p) => p.starter === true).length !== 11
    )
      return null;
    teams.push(t);
    let goals = 0,
      assists = 0,
      own = 0;
    let subsIn = 0,
      subsOut = 0;
    for (const p of r.roster) {
      const id = p.athlete?.id,
        apps = stat(p, "appearances");
      if (
        !id ||
        !/^\d+$/.test(id) ||
        ids.has(id) ||
        typeof p.starter !== "boolean" ||
        typeof p.subbedIn !== "boolean"
      )
        return null;
      ids.add(id);
      if (apps === 0 && !p.starter && !p.subbedIn) continue;
      if (apps !== 1 || p.starter === p.subbedIn) return null;
      const g = stat(p, "totalGoals"),
        a = stat(p, "goalAssists");
      if (
        g === null ||
        stat(p, "ownGoals") === null ||
        typeof p.subbedOut !== "boolean"
      )
        return null;
      if (p.subbedIn) subsIn++;
      if (p.subbedOut) subsOut++;
      goals += g;
      assists += a ?? 0;
      own += stat(p, "ownGoals") ?? 0;
      const name = p.athlete?.displayName?.trim();
      players.push({
        id,
        ...(league !== "eng.1" && name ? { name: name.slice(0, 80) } : {}),
        club: r.team.id,
        start: p.starter,
        goals: g,
        assists: a,
        shots: stat(p, "shotsOnTarget"),
        ...minutes(p),
      });
    }
    if (subsIn !== subsOut) return null;
    totals.push({ goals, own });
    if (
      goals > +t.score ||
      assists > +t.score ||
      own > +c.competitors.find((x) => x.homeAway !== side)!.score
    )
      return null;
  }
  if (
    totals.some(
      (t, i) => t.goals + totals[1 - i].own !== Number(teams[i].score),
    )
  )
    return null;
  if (teams[0].team.id === teams[1].team.id) return null;
  // Every goal a player scores is a shot on target. A club whose players' shots on target add up to
  // fewer than their goals has no real shot data (ESPN posts zeros for some lower-tier cup games):
  // its shots are unknown, never zero.
  for (const t of teams) {
    const own = players.filter((p) => p.club === t.team.id);
    const shots = own.reduce((n, p) => n + (p.shots ?? 0), 0);
    if (shots < own.reduce((n, p) => n + (p.goals ?? 0), 0))
      for (const p of own) p.shots = null;
  }
  return {
    event,
    kickoff: c.date,
    home: teams[0].team.displayName,
    away: teams[1].team.displayName,
    homeId: teams[0].team.id,
    awayId: teams[1].team.id,
    hg: +teams[0].score,
    ag: +teams[1].score,
    players,
  };
}

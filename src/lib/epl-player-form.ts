import type { Appearance } from "../../supabase/functions/soccer-paper/appearances";
import type { SportGame } from "./sport-contract";
import { faceKey } from "./zone-faces";
export type GameLog = {
  club: string;
  date: string;
  event: string;
  opponent: string;
  /** The competition the match was in (cup fixtures read every competition we store). */
  competition?: string;
  players: Appearance[] | null;
};

/** Short competition names for a history row. */
export const COMPETITION_SHORT: Record<string, string> = {
  "eng.1": "EPL",
  "esp.1": "LaLiga",
  "fra.1": "Ligue 1",
  "ita.1": "Serie A",
  "ger.1": "Bundesliga",
  "por.1": "Liga Portugal",
  "ned.1": "Eredivisie",
  "tur.1": "Süper Lig",
  "ksa.1": "Saudi Pro League",
  "sco.1": "Premiership",
  "bra.1": "Brasileirão",
  "uefa.champions": "UCL",
  "uefa.europa": "UEL",
  "eng.fa": "FA Cup",
  "ita.coppa_italia": "Coppa Italia",
};
export type Market = "goals" | "combined" | "assists" | "shots";
export function playerForm(
  log: GameLog[],
  club: string,
  id: string,
  market: Market,
  line: number | null,
  kickoff: number,
  starting: boolean,
) {
  const threshold = line === null ? 1 : Math.ceil(line);
  if (
    !Number.isSafeInteger(threshold) ||
    threshold < 1 ||
    (line !== null && line !== threshold - 0.5)
  )
    return null;
  const seen = new Set<string>();
  const games: (Appearance &
    Pick<GameLog, "event" | "date" | "opponent" | "competition"> & {
      value: number | null;
    })[] = [];
  let gap = false;
  for (const row of log
    .filter((r) => r.club === club)
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))) {
    if (
      !Number.isFinite(Date.parse(row.date)) ||
      Date.parse(row.date) >= kickoff ||
      seen.has(row.event)
    )
      return null;
    seen.add(row.event);
    if (!Array.isArray(row.players) || row.players.length < 11) {
      gap = true;
      break;
    }
    const hits = row.players.filter((p) => p.id === id && p.club === club);
    if (!hits.length) continue;
    if (hits.length !== 1) return null;
    const p = hits[0];
    const value =
      market === "combined"
        ? p.goals == null || p.assists == null
          ? null
          : p.goals + p.assists
        : p[market];
    games.push({
      ...p,
      event: row.event,
      date: row.date,
      opponent: row.opponent,
      competition: row.competition,
      value,
    });
    if (games.length === 20) break;
  }
  const windows = [5, 10, 20].flatMap((n) => {
    const sample = games.slice(0, n);
    if (sample.length < n || sample.some((g) => g.value == null)) return [];
    const hits = sample.filter((g) => g.value! >= threshold).length;
    return [{ n, hits, percent: Math.round((hits / n) * 100) }];
  });
  // Simple baseline in stat units, conditional on a verified start. Never a win probability.
  const starts = games.filter((g) => g.start).slice(0, 10);
  const projection =
    starting &&
    starts.length === 10 &&
    starts.every((g) => g.value !== null && g.value !== undefined)
      ? starts.reduce((sum, g, i) => sum + g.value! * (10 - i), 0) / 55
      : null;
  return { games, windows, projection, threshold, gap };
}

/**
 * Competitions have no static roster: a prop's player is the one entry, among both clubs' recorded
 * appearances, whose ESPN name folds to the same key. Two or none and the card shows no history.
 */
export function logIdentity(
  log: GameLog[],
  game: Pick<SportGame, "home" | "away">,
  player: string,
) {
  const key = faceKey(player);
  const clubs = [game.home.provider_id, game.away.provider_id];
  const found = new Map<string, { id: string; club: string }>();
  for (const row of log)
    for (const p of row.players ?? [])
      if (clubs.includes(p.club) && p.name && faceKey(p.name) === key)
        found.set(p.club + ":" + p.id, { id: p.id, club: p.club });
  return found.size === 1 ? [...found.values()][0] : null;
}

/** Exact club/athlete IDs from prior recorded appearances, not an inferred current roster.
 * Stop at the same missing-report boundary used by playerForm. No odds or player-name guessing.
 */
export function competitionPlayerChoices(log: GameLog[], game: SportGame) {
  const kickoff = Date.parse(game.start_time);
  if (!Number.isFinite(kickoff)) return [];
  const options = new Map<string, { key: string; id: string; club: string; name: string; team: string }>();
  for (const t of [game.home, game.away]) {
    const seen = new Set<string>();
    const rows = log.filter(r => r.club === t.provider_id).sort((a,b) => Date.parse(b.date) - Date.parse(a.date));
    for (const r of rows) {
      if (!Number.isFinite(Date.parse(r.date)) || Date.parse(r.date) >= kickoff || !/^\d{6,12}$/.test(r.event) || seen.has(r.event)) break;
      seen.add(r.event);
      if (!Array.isArray(r.players) || r.players.length < 11) break;
      const ids = new Set<string>();
      if (r.players.some(p => { if (p.club !== r.club || !/^\d+$/.test(p.id) || ids.has(p.id)) return true; ids.add(p.id); return false; })) break;
      for (const p of r.players) {
        if (!p.name?.trim()) continue;
        const key = t.provider_id + ":" + p.id;
        if (!options.has(key)) options.set(key, {key,id:p.id,club:t.provider_id,name:p.name.trim(),team:t.name});
      }
    }
  }
  return [...options.values()].sort((a,b) => a.team.localeCompare(b.team) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

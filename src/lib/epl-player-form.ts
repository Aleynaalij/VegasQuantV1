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

import { NFL_ABBR, parseCsv } from "@/lib/nfl-weekly-cards";

/**
 * The Replays list (REPLAY-004): finished games read straight from the same public files the
 * replays play from (nflverse for NFL, hoopR / SportsDataverse for NBA). A game is listed only
 * when its file has an end-of-game row, so every listed game can be replayed. Scores are the
 * source's final score; nothing is filled in.
 */
export type ReplaySide = { abbr: string; name: string; score: number };
export type ReplayGame = {
  sport: "nfl" | "nba";
  /** nflverse game_id (2026_13_BUF_LA) or ESPN game id (401910048). */
  id: string;
  /** ET calendar date, YYYY-MM-DD. */
  date: string;
  away: ReplaySide;
  home: ReplaySide;
  /** The replay page, with the query it needs. */
  href: string;
};

const NFL_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(NFL_ABBR).map(([name, abbr]) => [abbr, name]),
);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const int = (v: string | undefined) => (v != null && /^\d{1,3}$/.test(v) ? Number(v) : null);

/** The header plus every line that contains `marker`, so the rest of the season isn't parsed. */
function linesWith(csv: string, marker: string) {
  const nl = csv.indexOf("\n");
  const out = [csv.slice(0, nl)];
  let at = csv.indexOf(marker, nl);
  while (at !== -1) {
    const s = csv.lastIndexOf("\n", at) + 1;
    let e = csv.indexOf("\n", at);
    if (e === -1) e = csv.length;
    out.push(csv.slice(s, e));
    at = csv.indexOf(marker, e);
  }
  return out.join("\n");
}

const etDate = (t: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(t),
  );

const newestFirst = (a: ReplayGame, b: ReplayGame) =>
  b.date.localeCompare(a.date) || a.id.localeCompare(b.id);

/** Finished NFL games in one nflverse season file (decompressed text). */
export function nflverseIndex(csv: string): ReplayGame[] {
  const seen = new Set<string>();
  const out: ReplayGame[] = [];
  for (const r of parseCsv(linesWith(csv, "END GAME"))) {
    const away = NFL_NAME[r.away_team];
    const home = NFL_NAME[r.home_team];
    const as = int(r.total_away_score);
    const hs = int(r.total_home_score);
    if (r.desc !== "END GAME" || !away || !home || as == null || hs == null) continue;
    if (!/^\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/.test(r.game_id) || !DATE.test(r.game_date)) continue;
    if (seen.has(r.game_id)) continue;
    seen.add(r.game_id);
    // The replay finds the game by teams and Eastern date; midday UTC lands on the same date.
    const q = new URLSearchParams({ away, home, start: `${r.game_date}T17:00:00.000Z`, from: "/replays?sport=nfl" });
    out.push({
      sport: "nfl",
      id: r.game_id,
      date: r.game_date,
      away: { abbr: r.away_team, name: away, score: as },
      home: { abbr: r.home_team, name: home, score: hs },
      href: `/simulator/replay/${r.game_id}?${q}`,
    });
  }
  return out.sort(newestFirst);
}

/** Finished NBA games in one hoopR season file. */
export function hooprIndex(csv: string): ReplayGame[] {
  const seen = new Set<string>();
  const out: ReplayGame[] = [];
  for (const r of parseCsv(linesWith(csv, ",End Game,"))) {
    const as = int(r.away_score);
    const hs = int(r.home_score);
    const start = r.game_date_time ?? "";
    if (r.type_text !== "End Game" || as == null || hs == null) continue;
    if (!/^\d{6,12}$/.test(r.game_id) || Number.isNaN(Date.parse(start))) continue;
    const date = DATE.test(r.game_date ?? "") ? r.game_date : etDate(start);
    if (!r.home_team_abbrev || !r.away_team_abbrev || seen.has(r.game_id)) continue;
    seen.add(r.game_id);
    const name = (city?: string, mascot?: string) => [city, mascot].filter(Boolean).join(" ");
    const q = new URLSearchParams({ start: new Date(start).toISOString(), from: "/replays?sport=nba" });
    out.push({
      sport: "nba",
      id: r.game_id,
      date,
      away: { abbr: r.away_team_abbrev, name: name(r.away_team_name, r.away_team_mascot), score: as },
      home: { abbr: r.home_team_abbrev, name: name(r.home_team_name, r.home_team_mascot), score: hs },
      href: `/simulator/replay/nba/${r.game_id}?${q}`,
    });
  }
  return out.sort(newestFirst);
}

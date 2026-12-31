import { parseCredits } from "./nfl-credit";
import {
  LIVE_PATHS,
  SCORE_PATHS,
  type ScoreSport,
  parseScoreboard,
  reconcileScoreboardGames,
  freshLiveReceipt,
  sameGame,
  scoreboardDays,
  type LiveGame,
  type LiveSport,
} from "./live-scores";
import { parseGameSummary, type LiveSummary } from "./live-game";
import { boxIsFinal, parseLiveBox, type LiveBox } from "./live-sweat";

/** Server-side ESPN reads shared by the live routes. Cached 20 seconds by the fetch layer. */
export async function fetchLiveGames(sport: ScoreSport): Promise<LiveGame[]> {
  const boards = await Promise.all(
    scoreboardDays().map(async (day) => {
      const url = `https://site.api.espn.com/apis/site/v2/sports/${SCORE_PATHS[sport]}/scoreboard?dates=${day}&limit=500${sport === "ncaab" ? "&groups=50" : ""}`;
      const fresh = (r: Response) => freshLiveReceipt(Date.parse(r.headers.get("date") || ""), Date.now());
      let r = await fetch(url, { next: { revalidate: 20 }, signal: AbortSignal.timeout(8000) });
      // After a quiet spell the data cache can hand back a copy hours old while it refreshes in the
      // background. Games that had not started then would read as not started now (Dec 30: six NHL
      // games in the 2nd period showed as upcoming). An old receipt is read once more, uncached; the
      // CDN still shares that read across visitors.
      if (r.ok && !fresh(r)) {
        const again = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) }).catch(() => null);
        if (again?.ok) r = again;
      }
      if (!r.ok) throw Error(`Scores ${r.status}`);
      const games = parseScoreboard(await r.json());
      const receiptFresh = fresh(r);
      return { games, staleLiveIds: receiptFresh ? [] : games.filter(g => g.state === "in").map(g => g.id) };
    }),
  );
  // Reconcile all snapshots before removing stale live identities. Never let
  // filtering one board turn a contradictory duplicate into a verified final.
  const unavailable = new Set(boards.flatMap(board => board.staleLiveIds));
  const games = reconcileScoreboardGames(boards.flatMap(board => board.games))
    .filter(game => !unavailable.has(game.id));
  // A successful partial response replaces the previous snapshot; missing IDs
  // convey unavailable, not final or live. If nothing remains, retain 503.
  if (unavailable.size && !games.length) throw Error("Stale live scoreboard receipt");
  return games;
}

/** A game's live box score and whether ESPN's own summary marks it final. */
export async function fetchLiveBox(
  sport: "nba" | "nhl",
  id: string,
): Promise<{ players: LiveBox; final: boolean }> {
  if (!/^\d{1,15}$/.test(id)) throw Error("Bad game id");
  const r = await fetch(
    `https://site.api.espn.com/apis/site/v2/sports/${LIVE_PATHS[sport]}/summary?event=${id}`,
    { next: { revalidate: 20 }, signal: AbortSignal.timeout(8000) },
  );
  if (!r.ok) throw Error(`Box ${r.status}`);
  const data = await r.json();
  const players = parseLiveBox(sport, data);
  if (!players) throw Error("Unreadable box score");
  return { players, final: boxIsFinal(data) };
}

/**
 * One game's full live summary for the game hub (src/lib/live-game.ts). By ESPN id when the slate
 * stores it (NBA, NHL, college); otherwise the game is found on ESPN's scoreboard by its teams and
 * start time (NFL), the same match the live strip uses.
 */
export async function fetchGameSummary(
  sport: LiveSport,
  game: {
    id?: string | null;
    away?: string | null;
    home?: string | null;
    start?: string | null;
  },
): Promise<LiveSummary | null> {
  let id = game.id && /^\d{1,15}$/.test(game.id) ? game.id : null;
  if (!id && game.away && game.home && game.start) {
    const ours = { away: game.away, home: game.home, start: game.start };
    // The scoreboard for the game's own date (Eastern), not today's: a past or future game is
    // found too (Codex review, #336).
    const day = new Date(game.start)
      .toLocaleDateString("en-CA", { timeZone: "America/New_York" })
      .replaceAll("-", "");
    const r = await fetch(
      `https://site.api.espn.com/apis/site/v2/sports/${LIVE_PATHS[sport]}/scoreboard?dates=${day}&limit=500${sport === "ncaab" ? "&groups=50" : ""}`,
      { next: { revalidate: 20 }, signal: AbortSignal.timeout(8000) },
    );
    if (!r.ok) throw Error(`Scores ${r.status}`);
    const matches = parseScoreboard(await r.json()).filter((g) =>
      sameGame(g, ours),
    );
    id = matches.length === 1 ? matches[0].id : null;
  }
  if (!id) return null;
  const url = `https://site.api.espn.com/apis/site/v2/sports/${LIVE_PATHS[sport]}/summary?event=${id}`;
  let r = await fetch(url, { next: { revalidate: 15 }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw Error(`Summary ${r.status}`);
  let raw = await r.json();
  // As with the scoreboard: after a quiet spell the data cache can return a copy hours old. A
  // final cannot change, but an old in-progress or not-started copy is read once more, uncached
  // (Dec 31: an NHL game page fell back to a 15-minute-old score when this answered 503).
  if (!freshLiveReceipt(Date.parse(r.headers.get("date") || ""), Date.now()) && parseGameSummary(sport, raw)?.state !== "post") {
    const again = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) }).catch(() => null);
    if (again?.ok) {
      const body = await again.json().catch(() => null);
      if (body) {
        r = again;
        raw = body;
      }
    }
  }
  // A successful HTTP response can still carry the wrong event or no identity.
  const identities = [raw?.header?.id, raw?.header?.competitions?.[0]?.id]
    .filter((value) => value != null)
    .map(String);
  if (!identities.length || identities.some((value) => value !== id))
    return null;
  const summary = parseGameSummary(sport, raw);
  if (summary) {
    summary.eventId = id;
    const received = Date.parse(r.headers.get("date") || "");
    if (summary.state === "in" && !freshLiveReceipt(received, Date.now()))
      throw Error("Stale live game summary receipt");
    if (Number.isFinite(received))
      summary.sourceReceivedAt = new Date(received).toISOString();
  }
  if (summary && sport === "nfl") {
    summary.nflCredits = parseCredits(
      raw,
      id,
      Date.parse(r.headers.get("date") || ""),
    );
  }
  return summary;
}


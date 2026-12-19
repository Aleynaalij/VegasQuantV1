import type { SupabaseClient } from "@supabase/supabase-js";
import { loadSlate } from "./nba-tonight";
import { nameKey, type PlayerLine } from "./nba-research-tab";
import type { NbaSheetData, NbaSheetQuote } from "./nba-cheat-sheet-build";
import type { CheatSheetPayload } from "./nba-cheat-sheet-contract";
import { layLineCurrent } from "./lay-slip";

const markets = {
  player_points: "points",
  player_rebounds: "rebounds",
  player_assists: "assists",
  player_threes: "threes",
  player_points_rebounds_assists: "pra",
} as const;
const slateDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

type PropRow = {
  observed_at?: string | null;
  payload?: {
    book?: string;
    market?: string;
    outcomes?: {
      name?: string;
      description?: string;
      point?: number;
      price?: number;
    }[];
  } | null;
};

/**
 * A player's latest box-score team is not proof of his current team (trades). A player counts
 * for tonight's game only when a stored sportsbook prop for that game names him, his name maps
 * to exactly one athlete, and no other game on the slate also lists him. History stays joined by
 * athlete ID, so a traded player keeps games played for his former team. Everyone else on
 * tonight's teams is left out and counted, so the page can explain the gap.
 */
export function verifiedGamePlayers(
  games: readonly { id: string; home_team: string; away_team: string }[],
  players: readonly PlayerLine[],
  propRows: ReadonlyMap<string, readonly PropRow[]> | undefined,
) {
  const byName = new Map<string, PlayerLine | null>();
  for (const p of players) {
    const key = nameKey(p.player);
    const seen = byName.get(key);
    byName.set(
      key,
      seen === undefined || seen?.athlete_id === p.athlete_id ? p : null,
    );
  }
  const listed = new Map<string, Set<string>>();
  for (const game of games)
    for (const { payload } of propRows?.get(game.id) ?? [])
      for (const o of payload?.outcomes ?? []) {
        if ((o.name !== "Over" && o.name !== "Under") || !o.description)
          continue;
        const player = byName.get(nameKey(o.description));
        if (!player) continue;
        const at = listed.get(player.athlete_id) ?? new Set<string>();
        at.add(game.id);
        listed.set(player.athlete_id, at);
      }
  const byGame = new Map<string, PlayerLine[]>(games.map((g) => [g.id, []]));
  for (const p of players) {
    const at = listed.get(p.athlete_id);
    if (at?.size === 1) byGame.get([...at][0])?.push(p);
  }
  for (const list of byGame.values())
    list.sort(
      (a, b) => b.min - a.min || a.athlete_id.localeCompare(b.athlete_id),
    );
  const verified = new Set(
    [...byGame.values()].flat().map((p) => p.athlete_id),
  );
  const teams = new Set(games.flatMap((g) => [g.home_team, g.away_team]));
  const unverified = players.filter(
    (p) => teams.has(p.team) && !verified.has(p.athlete_id),
  ).length;
  return { byGame, unverified };
}

async function pages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
) {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const r = await page(from, from + 999);
    if (r.error) throw r.error;
    rows.push(...(r.data ?? []));
    if ((r.data ?? []).length < 1000) return rows;
  }
}
const num = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

export async function loadHomeCheatSheet(
  db: SupabaseClient,
  asOf = Date.now(),
): Promise<CheatSheetPayload> {
  const slate = await loadSlate(true, undefined, db, false, asOf);
  const games = slate.games.filter(
    (g) => !g.tipoff_tbd && Date.parse(g.tipoff) > asOf,
  );
  const id = slateDate.format(
    games.length ? new Date(games[0].tipoff) : new Date(asOf),
  );
  const dayGames = games.filter(
    (g) => slateDate.format(new Date(g.tipoff)) === id,
  );
  const { byGame, unverified } = verifiedGamePlayers(
    dayGames,
    slate.lines,
    slate.propRows,
  );
  const data: NbaSheetData = {
    games: dayGames.map((g) => ({
      id: g.id,
      matchup: `${g.away_abbreviation ?? g.away_team} @ ${g.home_abbreviation ?? g.home_team}`,
      away: g.away_team,
      home: g.home_team,
      awayAbbr: g.away_abbreviation ?? null,
      homeAbbr: g.home_abbreviation ?? null,
      tipoff: g.tipoff,
    })),
    players: [],
    quotes: [],
  };
  for (const game of dayGames) {
    const players = byGame.get(game.id) ?? [];
    const seen = new Set<string>();
    for (const { observed_at, payload } of slate.propRows?.get(game.id) ?? []) {
      const { book, market: rawMarket } = payload ?? {};
      if (!book || !rawMarket || !Object.hasOwn(markets, rawMarket)) continue;
      // Rows come newest first: the first board per book and prop is its latest.
      const key = JSON.stringify([book, rawMarket]);
      if (seen.has(key)) continue;
      seen.add(key);
      const market = markets[rawMarket as keyof typeof markets];
      const quotes = new Map<string, NbaSheetQuote | null>();
      for (const o of payload?.outcomes ?? []) {
        if (
          (o.name !== "Over" && o.name !== "Under") ||
          !o.description ||
          typeof o.point !== "number" ||
          typeof o.price !== "number" ||
          !Number.isFinite(o.price) ||
          Math.abs(o.price) < 100
        )
          continue;
        const matches = players.filter(
          (x) => nameKey(x.player) === nameKey(o.description!),
        );
        if (matches.length !== 1) continue;
        const [player] = matches;
        const side = o.name === "Over" ? "over" : "under";
        const rowKey = JSON.stringify([player.athlete_id, side, o.point]);
        const observedAt = observed_at ?? "";
        const quote: NbaSheetQuote = {
          athleteId: player.athlete_id,
          gameId: game.id,
          market,
          side,
          line: o.point,
          book,
          price: o.price,
          observedAt,
          current:
            Number.isFinite(Date.parse(observedAt)) &&
            Date.parse(observedAt) <= asOf &&
            layLineCurrent(observedAt, game.tipoff, asOf),
        };
        // Two different prices for one line on one board: keep neither.
        if (!quotes.has(rowKey)) quotes.set(rowKey, quote);
        else if (quotes.get(rowKey)?.price !== o.price) quotes.set(rowKey, null);
      }
      for (const q of quotes.values()) if (q) data.quotes.push(q);
    }
  }
  const verified = dayGames.flatMap((game) =>
    (byGame.get(game.id) ?? []).map((p) => ({ game, p })),
  );
  const ids = [...new Set(verified.map((x) => x.p.athlete_id))];
  const extra = new Map<string, (number | null)[]>();
  const quarter = new Map<string, (number | null)[]>();
  let quarterUnavailable = false;
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const [box, q1] = await Promise.all([
      pages<{ game_id: string; athlete_id: string; steals: unknown; blocks: unknown; turnovers: unknown }>(
        (from, to) =>
          db
            .from("nba_player_results")
            .select("game_id,athlete_id,steals,blocks,turnovers")
            .eq("played", true)
            .in("athlete_id", chunk)
            .order("game_id")
            .order("athlete_id")
            .range(from, to),
      ),
      pages<{ game_id: string; athlete_id: string; points: unknown; rebounds: unknown; assists: unknown }>(
        (from, to) =>
          db
            .from("nba_player_periods")
            .select("game_id,athlete_id,points,rebounds,assists")
            .eq("period", 1)
            .in("athlete_id", chunk)
            .order("game_id")
            .order("athlete_id")
            .range(from, to),
      ).catch(() => {
        quarterUnavailable = true;
        return [];
      }),
    ]);
    for (const r of box)
      extra.set(`${r.athlete_id}|${r.game_id}`, [num(r.steals), num(r.blocks), num(r.turnovers)]);
    for (const r of q1)
      quarter.set(`${r.athlete_id}|${r.game_id}`, [num(r.points), num(r.rebounds), num(r.assists)]);
  }
  for (const { game, p } of verified) {
    const home = p.team === game.home_team;
    data.players.push({
      id: p.athlete_id,
      name: p.player,
      gameId: game.id,
      team: home ? (game.home_abbreviation ?? game.home_team) : (game.away_abbreviation ?? game.away_team),
      opp: home ? (game.away_abbreviation ?? game.away_team) : (game.home_abbreviation ?? game.home_team),
      home,
      log: p.games.flatMap((g) => {
        if (!g.game || !g.at) return [];
        const key = `${p.athlete_id}|${g.game}`;
        const [stl, blk, tov] = extra.get(key) ?? [null, null, null];
        return [
          {
            g: g.game,
            at: g.at,
            opp: g.opp ?? null,
            home: g.home ?? null,
            full: [num(g.pts), num(g.reb), num(g.ast), num(g.tpm ?? null), stl, blk, tov],
            q1: quarter.get(key) ?? null,
          },
        ];
      }),
    });
  }
  return {
    slate: id,
    rows: [],
    nba: data,
    quarterUnavailable,
    teamUnverified: unverified,
  };
}

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadSlate } from "./nba-tonight";
import { nameKey, type PlayerLine } from "./nba-research-tab";
import {
  buildCheatSheetRow,
  type SheetLine,
} from "./nba-cheat-sheet-scoring";
import type {
  CheatSheetPayload,
  CheatSheetRow,
} from "./nba-cheat-sheet-contract";
import { layLineCurrent } from "./lay-slip";

type NbaMarket = "points" | "rebounds" | "assists" | "threes";
const markets = {
  player_points: "points",
  player_rebounds: "rebounds",
  player_assists: "assists",
  player_threes: "threes",
} as const;
type Raw = {
  game_id: string;
  points: number | null;
  rebounds: number | null;
  assists: number | null;
  threes?: number | null;
};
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
    outcomes?: { name?: string; description?: string }[];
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
  type Candidate = {
    line: SheetLine;
    player: PlayerLine;
    game: (typeof games)[number];
  };
  const candidates: Candidate[] = [];
  const groups: { game: (typeof games)[number]; players: PlayerLine[] }[] = [];
  const { byGame, unverified } = verifiedGamePlayers(
    dayGames,
    slate.lines,
    slate.propRows,
  );
  for (const game of dayGames) {
    const players = byGame.get(game.id) ?? [];
    groups.push({ game, players });
    const seen = new Set<string>();
    for (const { observed_at, payload } of slate.propRows?.get(game.id) ?? []) {
      const { book, market: rawMarket } = payload ?? {};
      if (!book || !rawMarket || !Object.hasOwn(markets, rawMarket)) continue;
      const key = JSON.stringify([book, rawMarket]);
      if (seen.has(key)) continue;
      seen.add(key);
      const market = markets[rawMarket as keyof typeof markets];
      const quotes = new Map<string, Candidate | null>();
      for (const o of payload?.outcomes ?? []) {
        if (
          (o.name !== "Over" && o.name !== "Under") ||
          !o.description ||
          typeof o.point !== "number" ||
          typeof o.price !== "number"
        )
          continue;
        const matches = players.filter(
          (x) => nameKey(x.player) === nameKey(o.description!),
        );
        if (matches.length !== 1) continue;
        const [player] = matches;
        const side = o.name === "Over" ? "over" : "under";
        const rowKey = JSON.stringify([player.athlete_id, side, o.point]);
        const line: SheetLine = {
          gameId: game.id,
          athleteId: player.athlete_id,
          period: "full",
          market,
          side,
          line: o.point,
          quote: { book, price: o.price, observedAt: observed_at ?? "" },
        };
        if (!quotes.has(rowKey)) quotes.set(rowKey, { line, player, game });
        else if (quotes.get(rowKey)?.line.quote?.price !== o.price)
          quotes.set(rowKey, null);
      }
      for (const q of quotes.values()) if (q) candidates.push(q);
    }
  }
  const priority = groups.flatMap(({ game, players }) => {
    const withQuote = new Set(
      candidates
        .filter((x) => x.game.id === game.id)
        .map((x) => x.player.athlete_id),
    );
    return [...players].sort(
      (a, b) =>
        Number(withQuote.has(b.athlete_id)) -
        Number(withQuote.has(a.athlete_id)),
    );
  });
  // Bound the first release by player count; ensure each game contributes before adding depth.
  const ordered = [
    ...groups.flatMap(({ players }) => players.slice(0, 2)),
    ...priority,
  ];
  const selected = [
    ...new Map(ordered.map((p) => [p.athlete_id, p])).values(),
  ].slice(0, 24);
  const histories = new Map<
    string,
    { day: string; game: string; full?: Raw; q1?: Raw }[]
  >();
  let quarterUnavailable = false;
  for (let i = 0; i < selected.length; i += 6) {
    await Promise.all(
      selected.slice(i, i + 6).map(async (p) => {
        const recent = p.games
          .flatMap((g) => (g.game && g.at ? [{ game: g.game, day: g.at }] : []))
          .slice(0, 10);
        const ids = [...new Set(recent.map((g) => g.game))];
        if (!ids.length) return;
        const [full, q1] = await Promise.all([
          db
            .from("nba_player_results")
            .select("game_id,points,rebounds,assists,threes")
            .eq("played", true)
            .eq("athlete_id", p.athlete_id)
            .in("game_id", ids),
          db
            .from("nba_player_periods")
            .select("game_id,points,rebounds,assists")
            .eq("period", 1)
            .eq("athlete_id", p.athlete_id)
            .in("game_id", ids),
        ]);
        if (full.error) throw full.error;
        if (q1.error) quarterUnavailable = true;
        const a = new Map<string, Raw>(
          (full.data ?? []).map((r) => [r.game_id, r]),
        );
        const b = new Map<string, Raw>(
          (q1.data ?? []).map((r) => [r.game_id, r]),
        );
        histories.set(
          p.athlete_id,
          recent.map((g) => ({ ...g, full: a.get(g.game), q1: b.get(g.game) })),
        );
      }),
    );
  }
  if (!quarterUnavailable)
    for (const { game, players } of groups)
      for (const player of players) {
        for (const market of ["points", "rebounds", "assists"] as const) {
          const logs = (histories.get(player.athlete_id) ?? [])
            .flatMap((x) => {
              const v = x.q1?.[market];
              return typeof v === "number" ? [v] : [];
            })
            .sort((a, b) => a - b);
          if (!logs.length) continue;
          for (const side of ["over", "under"] as const)
            candidates.push({
              player,
              game,
              line: {
                gameId: game.id,
                athleteId: player.athlete_id,
                period: "q1",
                market,
                side,
                line: logs[Math.floor(logs.length / 2)] + 0.5,
                quote: null,
              },
            });
        }
      }
  const rows: CheatSheetRow[] = [];
  for (const { line, player, game } of candidates) {
    const logs = histories.get(player.athlete_id);
    if (!logs) continue;
    const current =
      !line.quote || layLineCurrent(line.quote.observedAt, game.tipoff, asOf);
    const score = buildCheatSheetRow(
      line,
      logs.map((g) => ({
        athleteId: player.athlete_id,
        gameId: g.game,
        completedAt: g.day,
        market: line.market,
        period: line.period,
        value: g[line.period]?.[line.market as NbaMarket] ?? null,
      })),
      { asOf, maxAgeMs: current ? Number.MAX_SAFE_INTEGER : 0 },
    );
    if (!score || score.status === "unavailable") continue;
    const { book, observedAt, price, hits, misses, pushes, sample, status } =
      score;
    const row = {
      gameId: game.id,
      period: line.period,
      market: line.market,
      side: line.side,
      line: line.line,
      player: player.player,
      matchup: `${game.away_abbreviation ?? game.away_team} @ ${game.home_abbreviation ?? game.home_team}`,
      book,
      observedAt,
      price,
      hits,
      misses,
      pushes,
      sample,
      status,
    };
    const href =
      "/nba/props/player?" +
      new URLSearchParams({
        game: game.id,
        athlete: player.athlete_id,
        stat: { points: "pts", rebounds: "reb", assists: "ast", threes: "tpm" }[
          line.market as NbaMarket
        ],
        ...(line.period === "q1" ? { scope: "q1" } : {}),
      });
    const id = createHash("sha256")
      .update(JSON.stringify([player.athlete_id, row]))
      .digest("base64url")
      .slice(0, 24);
    rows.push({ ...row, id, href });
  }
  rows.sort(
    (a, b) =>
      Number(b.status === "current") - Number(a.status === "current") ||
      b.sample - a.sample ||
      a.player.localeCompare(b.player) ||
      a.id.localeCompare(b.id),
  );
  return { slate: id, rows, quarterUnavailable, teamUnverified: unverified };
}

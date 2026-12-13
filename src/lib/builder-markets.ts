import { propStat, type SlipLeg } from "./lay-slip";
import {
  eligibleSlotGames,
  type SlotGame,
  type SlotObservation,
} from "./slot-markets";
import type { SportPage } from "./sport-contract";

const MAX_AGE = { nfl: 60 * 60_000, nhl: 30 * 60_000 } as const;

type Outcome = {
  sport: "nhl" | "nfl";
  gameId: string;
  game: string;
  tipoff: string;
  market: string;
  player: string;
  athleteId?: string | null;
  line?: number | null;
  price?: number;
  direction?: string | null;
  observed: number;
  expires: number;
};

export type NflBuilderObservation = SlotObservation & {
  provider: string;
  payload: SlotObservation["payload"] & {
    quote_phase?: string;
    period?: string;
  };
};

function pairs(outcomes: Outcome[], now: number): SlipLeg[] {
  const rows = new Map<string, SlipLeg>();
  const ambiguousSog = new Set<string>();
  for (const o of outcomes) {
    const stat = propStat(o.sport, o.market);
    const player = typeof o.player === "string" ? o.player.trim() : "";
    const expiry = Math.min(o.expires, o.observed + MAX_AGE[o.sport]);
    if (
      !stat ||
      !player ||
      player.length > 60 ||
      !Number.isFinite(o.observed) ||
      o.observed > now ||
      !Number.isFinite(expiry) ||
      expiry <= now ||
      !(Date.parse(o.tipoff) > now) ||
      typeof o.line !== "number" ||
      !Number.isFinite(o.line) ||
      o.line < 0 ||
      o.line > 1000 ||
      typeof o.price !== "number" ||
      !Number.isInteger(o.price) ||
      Math.abs(o.price) < 100 ||
      (o.direction !== "Over" && o.direction !== "Under")
    )
      continue;
    const side = o.direction === "Over" ? "over" : "under";
    const key = `${o.gameId}|${o.market}|${o.sport}|${player.toLowerCase()}|${o.line}`;
    const row = rows.get(key) ?? {
      key,
      player,
      stat,
      sport: o.sport,
      line: o.line,
      side: "over",
      athleteId: o.athleteId ?? "",
      over: null,
      under: null,
      game: o.game,
      tipoff: o.tipoff,
      addedAt: new Date(now).toISOString(),
      expiresAt: new Date(expiry).toISOString(),
    };
    if (
      o.market === "player_shots_on_goal" &&
      (row[side] !== null || row.player !== player)
    )
      ambiguousSog.add(key);
    row[side] ??= o.price;
    if (Date.parse(row.expiresAt ?? "") > expiry)
      row.expiresAt = new Date(expiry).toISOString();
    rows.set(key, row);
  }
  // The shared slip supports switching sides. Only include verified two-sided pairs.
  return [...rows.values()]
    .filter(
      (o) => o.over !== null && o.under !== null && !ambiguousSog.has(o.key),
    )
    .sort(
      (a, b) =>
        a.tipoff.localeCompare(b.tipoff) ||
        a.player.localeCompare(b.player) ||
        a.stat.localeCompare(b.stat),
    );
}

export function nflBuilderMarkets(
  games: SlotGame[],
  snapshots: NflBuilderObservation[],
  now: number,
) {
  const byGame = new Map(
    eligibleSlotGames(games, now, "nfl").map((g) => [g.id, g]),
  );
  const seen = new Set<string>();
  const rows: Outcome[] = [];
  for (const snap of [...snapshots].sort(
    (a, b) =>
      Date.parse(b.recorded_at) - Date.parse(a.recorded_at) ||
      b.id.localeCompare(a.id),
  )) {
    const game = byGame.get(snap.game_id);
    const market = snap.payload?.market;
    if (
      !game ||
      !market ||
      !propStat("nfl", market) ||
      snap.payload?.book !== "FanDuel" ||
      snap.provider !== "The Odds API props" ||
      (snap.payload.quote_phase != null &&
        snap.payload.quote_phase !== "pregame") ||
      (snap.payload.period != null && snap.payload.period !== "full_game")
    )
      continue;
    const key = `${snap.game_id}|${market}`;
    if (seen.has(key)) continue;
    seen.add(key); // A newer withdrawal or invalid snapshot never revives an old line.
    if (
      !snap.source.startsWith("https://") ||
      !(Date.parse(snap.recorded_at) <= now)
    )
      continue;
    const observed = Date.parse(snap.observed_at ?? "");
    for (const outcome of snap.payload.outcomes ?? []) {
      rows.push({
        sport: "nfl",
        gameId: game.id,
        game: `${game.away_team} @ ${game.home_team}`,
        tipoff: game.kickoff,
        market,
        player: outcome.description ?? "",
        line: outcome.point,
        price: outcome.price,
        direction: outcome.name,
        observed,
        expires: observed + MAX_AGE.nfl,
      });
    }
  }
  return pairs(rows, now);
}

/** The same upcoming schedule used by the NHL board and its coverage denominator. */
export const nhlPregameGames = (page: SportPage, now: number) =>
  (page.games ?? []).filter(
    (g) =>
      g.sport === "nhl" &&
      g.completed === false &&
      g.start_time_tbd === false &&
      Date.parse(g.start_time) > now &&
      !/FINAL|CANCEL|POSTPON|SUSPEND|IN_PROGRESS|LIVE/i.test(g.status),
  );

export function nhlBuilderMarkets(page: SportPage, now: number) {
  if (page.sport !== "nhl" || page.access !== true) return [];
  const games = new Map(nhlPregameGames(page, now).map((g) => [g.id, g]));
  const newest = new Map<string, number>();
  for (const m of page.markets ?? []) {
    const time = Date.parse(m.observed_at);
    if (m.sport === "nhl" && m.book === "FanDuel" && Number.isFinite(time)) {
      const key = `${m.game_id}|${m.market}`;
      newest.set(key, Math.max(newest.get(key) ?? -Infinity, time));
    }
  }
  return pairs(
    (page.markets ?? []).flatMap((m): Outcome[] => {
      const g = games.get(m.game_id);
      const observed = Date.parse(m.observed_at);
      if (
        !g ||
        m.sport !== "nhl" ||
        m.book !== "FanDuel" ||
        m.period !== "full_game" ||
        m.settlement !== "skater_stats_excluding_shootout" ||
        !m.source?.url.startsWith("https://") ||
        observed !== newest.get(`${m.game_id}|${m.market}`)
      )
        return [];
      return [
        {
          sport: "nhl",
          gameId: g.id,
          game: `${g.away.name} @ ${g.home.name}`,
          tipoff: g.start_time,
          market: m.market,
          player: m.player ?? "",
          athleteId: m.athlete_id,
          line: m.line,
          price: m.odds,
          direction: m.direction,
          observed,
          expires: Date.parse(m.expires_at),
        },
      ];
    }),
    now,
  );
}

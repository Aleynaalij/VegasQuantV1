import { keys, type League } from "./registry.ts";
import {
  BOOK_NAMES,
  gameForEvent,
  normalizeMarkets,
  type BookKey,
} from "../sports-sync/normalize.ts";
import type {
  SportGame,
  SportSource,
} from "../../../src/lib/sport-contract.ts";
export function identity(l: League, e: any, games: SportGame[], now: number) {
  if (
    e?.sport_key !== keys[l] ||
    !/^([a-f0-9]{32})$/.test(e.id) ||
    typeof e.home_team !== "string" ||
    typeof e.away_team !== "string" ||
    typeof e.commence_time !== "string"
  )
    return null;
  const g = gameForEvent(
    e,
    games.filter(
      (x) => x.sport === "soccer" && x.id === l + ":" + x.provider_id,
    ),
  );
  return g &&
    !g.completed &&
    !g.start_time_tbd &&
    /^(STATUS_)?SCHEDULED$/.test(g.status) &&
    Date.parse(g.start_time) === Date.parse(e.commence_time) &&
    Date.parse(g.start_time) > now &&
    gameForEvent({ ...e, home_team: e.away_team, away_team: e.home_team }, [
      { ...g, neutral_site: false },
    ]) === null
    ? g
    : null;
}
export function snapshots(
  l: League,
  g: SportGame,
  event: any,
  source: SportSource,
  markets: string[],
  now: number,
) {
  if (
    identity(l, event, [g], now)?.id !== g.id ||
    !Array.isArray(event.bookmakers)
  )
    throw Error("Invalid fixture");
  const clean = {
    ...event,
    bookmakers: event.bookmakers
      .filter((b: any) => b && !b.suspended_at && Array.isArray(b.markets))
      .map((b: any) => ({
        ...b,
        markets: b.markets
          .filter(
            (m: any) =>
              markets.includes(m?.key) &&
              !m.suspended_at &&
              Array.isArray(m.outcomes),
          )
          .map((m: any) => ({
            ...m,
            outcomes: m.outcomes.filter(
              (o: any) =>
                o &&
                !o.suspended_at &&
                (!m.key.startsWith("player_") ||
                  typeof o.description === "string"),
            ),
          })),
      })),
  };
  return (Object.keys(BOOK_NAMES) as BookKey[]).flatMap((book) => {
    const rows = normalizeMarkets(
      clean,
      "soccer",
      [g],
      source,
      now,
      book,
      keys[l],
    );
    return markets.map((market) => ({
      book: BOOK_NAMES[book],
      market,
      observed_at: source.retrieved_at,
      outcomes: rows
        .filter((r) => r.market === market)
        .map((r) => ({
          name: r.side || r.direction || undefined,
          price: r.odds,
          description: r.player ?? undefined,
          point: r.line ?? undefined,
          provider_updated_at: r.observed_at,
        })),
    }));
  });
}

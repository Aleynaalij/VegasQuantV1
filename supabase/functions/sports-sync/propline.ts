import type { SportGame } from "../../../src/lib/sport-contract.ts";
import { COMBINED_MAX_AGE, playerKey } from "../../../src/lib/best-price.ts";
import {
  observeQuota,
  PropLineLimited,
  retryAfterMs,
} from "../live-sync/propline-gate.ts";

const books = { fanduel: "FanDuel", fanatics: "Fanatics" };
const market = "goal_or_assist";
const url =
  "https://api.prop-line.com/v1/sports/soccer_epl/odds?markets=goal_or_assist&bookmakers=fanduel,fanatics";
type ObjectRow = Record<string, unknown>;
const rows = (value: unknown): ObjectRow[] =>
  Array.isArray(value)
    ? value.filter((x) => x && typeof x === "object" && !Array.isArray(x))
    : [];
const time = (value: unknown) =>
  typeof value === "string" && /(Z|[+-]\d\d:\d\d)$/.test(value)
    ? Date.parse(value)
    : NaN;

export function upcomingEpl(g: SportGame, now: number) {
  const gap = Date.parse(g.start_time) - now;
  return (
    g.sport === "soccer" &&
    !g.completed &&
    !g.start_time_tbd &&
    /^(STATUS_)?SCHEDULED$/.test(g.status) &&
    gap > 0 &&
    gap <= 86400000
  );
}

// Only direct, pregame, full-match named-player selections. A missing book or
// withdrawn player replaces the last snapshot. No combination of individual odds.
export function propLineSnapshots(
  data: unknown,
  games: SportGame[],
  now: number,
) {
  if (!Array.isArray(data) || rows(data).length !== data.length)
    throw Error("Invalid PropLine response");
  const events = rows(data);
  const eligible = games.filter((g) => upcomingEpl(g, now));
  const fresh = (at: number) => at <= now && now - at <= COMBINED_MAX_AGE;
  return eligible.flatMap((g) => {
    const matches = (e: ObjectRow, game: SportGame) =>
      e.sport_key === "soccer_epl" &&
      time(e.commence_time) === Date.parse(game.start_time) &&
      e.home_team_id === "espn.soccer:" + game.home.provider_id &&
      e.away_team_id === "espn.soccer:" + game.away.provider_id;
    const found = events.filter((e) => matches(e, g));
    const event =
      found.length === 1 &&
      eligible.filter((x) => matches(found[0], x)).length === 1
        ? found[0]
        : undefined;
    const board =
      event &&
      event.live === false &&
      event.is_outright === false &&
      typeof event.id === "string" &&
      /^\d+$/.test(event.id)
        ? rows(event.bookmakers)
        : [];
    return Object.entries(books).map(([key, book]) => {
      const b = board.filter((v) => v.key === key);
      const markets =
        b.length === 1
          ? rows(b[0].markets).filter((v) => v.key === market)
          : [];
      const m = markets.length === 1 ? markets[0] : undefined;
      const available =
        m &&
        m.period === null &&
        m.suspended_at === null &&
        m.line_type === "main" &&
        fresh(time(m.last_update))
          ? rows(m.outcomes)
          : [];
      const names = new Set<string>();
      const duplicates = new Set<string>();
      const outcomes = available.flatMap((o) => {
        if (
          typeof o.name !== "string" ||
          !o.name.trim() ||
          o.name.length > 120 ||
          o.point !== null ||
          o.side !== null ||
          // FanDuel repeats the player name. Reject any other qualifier.
          (o.description !== "" && !(key === "fanduel" && o.description === o.name)) ||
          o.suspended_at != null ||
          typeof o.price !== "number" ||
          !Number.isInteger(o.price) ||
          Math.abs(o.price) < 100 ||
          Math.abs(o.price) > 100000
        )
          return [];
        const name = playerKey(o.name);
        if (!name || /^(yes|no|over|under|draw|none|other)$/.test(name))
          return [];
        if (names.has(name)) duplicates.add(name);
        names.add(name);
        const at = Math.min(time(m?.last_update), time(o.last_seen_at));
        if (!fresh(at) || !fresh(time(o.last_seen_at))) return [];
        return [
          {
            name: "Yes",
            description: o.name.trim(),
            price: o.price,
            provider_updated_at: new Date(at).toISOString(),
            event_id: event?.id,
          },
        ];
      });
      return {
        game_id: g.id,
        book,
        market,
        observed_at: new Date(now).toISOString(),
        outcomes: outcomes.filter(
          (o) => !duplicates.has(playerKey(o.description)),
        ),
      };
    });
  });
}

export async function readPropLine(
  key: string,
  request = fetch,
): Promise<unknown> {
  if (!key.trim()) throw Error("PropLine secret missing");
  // Only the numeric HTTP status leaves this function: never a body, header or the key.
  let status = 0;
  let retryAfter: number | null = null;
  try {
    const response = await request(url, {
      headers: { "X-API-Key": key, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    observeQuota(response.headers);
    if (!response.ok) {
      status = response.status;
      // Only the parsed wait is kept from a refusal: a number, never header text.
      if (status === 429)
        retryAfter = retryAfterMs(response.headers.get("retry-after"), Date.now());
    } else return await response.json();
  } catch {
    // Never forward a response body, request or upstream exception into feed logs.
    throw Error("PropLine request failed");
  }
  if (status === 429) throw new PropLineLimited(retryAfter);
  throw Error(`PropLine request failed (HTTP ${status})`);
}

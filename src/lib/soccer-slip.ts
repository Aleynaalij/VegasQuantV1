import { legClosed, PROP_MARKETS, SOCCER_BOOKS, type SlipLeg } from "./lay-slip";
import type { PropRow } from "./soccer-desk";
import type { SoccerCard } from "./soccer-player-cards";

/** How long a soccer prop quote stays usable: the desk's PROPS_MAX_AGE, which Save also applies. */
const QUOTE_LIFE_MS = 24 * 60 * 60_000;

/** Hide the Soccer dock until there is a usable soccer selection. Keep the shared slip intact. */
export function showSoccerSlip(access: boolean, legs: readonly SlipLeg[], now: number) {
  return access && legs.some((leg) => leg.sport === "soccer" && !legClosed(leg, now));
}

type SoccerMarket = keyof typeof PROP_MARKETS.soccer;

/** The market a card row is quoted in, or null for a row that is not one of the card's lines. */
export function soccerMarket(c: SoccerCard, row: PropRow): SoccerMarket | null {
  if (row === c.scorer) return "player_goal_scorer_anytime";
  if (row === c.shots) return "player_shots_on_target";
  if (row === c.assist) return "player_assists";
  return null;
}

/**
 * A Prop Finder row as a slip leg: over only, at the best book's price. Anytime goalscorer is the
 * same outcome as over 0.5 goals, so it is carried at 0.5. Null when the row cannot be saved
 * (started match, no price, a book Save does not read, or a quote too old to be current).
 */
export function soccerSlipLeg(
  c: SoccerCard,
  row: PropRow,
  now: number,
): SlipLeg | null {
  const market = soccerMarket(c, row);
  if (!market) return null;
  const line = market === "player_goal_scorer_anytime" ? 0.5 : row.line;
  const kickoff = Date.parse(c.game.start_time);
  const quoted = Date.parse(row.best.observedAt);
  const player = c.player.trim();
  if (
    typeof line !== "number" ||
    !Number.isFinite(line) ||
    line <= 0 ||
    c.game.start_time_tbd ||
    !(kickoff > now) ||
    !Number.isFinite(quoted) ||
    quoted > now ||
    !Number.isInteger(row.best.price) ||
    Math.abs(row.best.price) < 100 ||
    !(SOCCER_BOOKS as readonly string[]).includes(row.best.book) ||
    player.length < 2 ||
    player.length > 60
  )
    return null;
  const expires = Math.min(kickoff, quoted + QUOTE_LIFE_MS);
  if (expires <= now) return null;
  return {
    key: `${c.game.id}|${market}|soccer|${player.toLowerCase()}|${line}`,
    player,
    athleteId: "",
    sport: "soccer",
    expiresAt: new Date(expires).toISOString(),
    stat: PROP_MARKETS.soccer[market],
    line,
    side: "over",
    over: row.best.price,
    under: null,
    game: `${c.game.home.abbreviation} v ${c.game.away.abbreviation}`,
    tipoff: c.game.start_time,
    addedAt: new Date(now).toISOString(),
    book: row.best.book,
  };
}

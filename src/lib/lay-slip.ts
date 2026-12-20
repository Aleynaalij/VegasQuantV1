/**
 * The Build a Lay slip: legs a member picks from the Prop Finder, kept on their device.
 * Pure helpers so the rules are testable: one leg per player and stat, legs close at tip-off,
 * and anything read back from storage is validated before it is shown.
 */

export const PROP_MARKETS = {
  nba: { player_points: "PTS", player_rebounds: "REB" },
  nhl: {
    player_points: "PTS",
    player_goals: "GOALS",
    player_shots_on_goal: "SOG",
  },
  nfl: {
    player_pass_yds: "PASS YDS",
    player_rush_yds: "RUSH YDS",
    player_reception_yds: "REC YDS",
  },
  // Premier League props from several books; anytime goalscorer is saved as over 0.5 goals.
  soccer: {
    player_goal_scorer_anytime: "GOAL",
    player_shots_on_target: "SOT",
    player_assists: "AST",
  },
} as const;

export type PropSport = keyof typeof PROP_MARKETS;

export function propStat(sport: PropSport, market: string): string | undefined {
  const markets: Readonly<Record<string, string>> = PROP_MARKETS[sport];
  return Object.hasOwn(markets, market) ? markets[market] : undefined;
}

export type SlipSide = "over" | "under";

export type SlipLeg = {
  /** An inclusive, unpriced entertainment target. Never a quoted Over. */
  inclusive?: true;
  /** The Prop Finder row key (player · market · game). */
  key: string;
  player: string;
  athleteId: string;
  /** Missing on existing NBA legs. */
  sport?: PropSport;
  expiresAt?: string;
  /** Original NBA book observation, not the time the member added the leg. */
  observedAt?: string;
  stat: string;
  line: number;
  side: SlipSide;
  /** American odds for each side when the row was added; null when the book had none. */
  over: number | null;
  under: number | null;
  /** "WSH @ MIA". */
  game: string;
  tipoff: string;
  addedAt: string;
  /** The book quoting this price. Soccer only: the other sports use FanDuel. */
  book?: string;
};

export const SLIP_MAX = 12;
// Entertainment targets are device-only and never sent to the priced lay RPC.
export const TICKET_MAX = 12;
export function slipFull(legs: readonly SlipLeg[], ticket = false) {
  return (
    legs.filter((l) => !!l.inclusive === ticket).length >=
    (ticket ? TICKET_MAX : SLIP_MAX)
  );
}

/** Books a soccer leg may be priced from (sports_book_quotes). */
export const SOCCER_BOOKS = [
  "FanDuel",
  "DraftKings",
  "BetMGM",
  "Caesars",
  "BetRivers",
  "Fanatics",
] as const;

export const slipStorageKey = (owner: string) =>
  `vq-lay-slip-v1:${owner || "guest"}`;

/** A leg's family: the same player and stat may appear only once on a slip. */
export const slipFamily = (l: Pick<SlipLeg, "player" | "stat" | "sport">) =>
  `${l.sport ?? "nba"}|${l.player.trim().toLowerCase()}|${l.stat}`;

export function hasLeg(slip: SlipLeg[], key: string) {
  return slip.some((l) => l.key === key);
}

/**
 * Add a leg, or remove it if it is already on the slip. A different line for the same player and
 * stat replaces the earlier one rather than stacking two targets.
 */
export function toggleLeg(slip: SlipLeg[], leg: SlipLeg): SlipLeg[] {
  if (hasLeg(slip, leg.key)) return slip.filter((l) => l.key !== leg.key);
  const rest = slip.filter((l) => slipFamily(l) !== slipFamily(leg));
  if (slipFull(rest, !!leg.inclusive)) return slip;
  return [...rest, leg];
}

export function removeLeg(slip: SlipLeg[], key: string) {
  return slip.filter((l) => l.key !== key);
}

/** Whether a leg can switch to the other side. Soccer props are quoted over only. */
export const canFlip = (l: Pick<SlipLeg, "sport" | "inclusive">) =>
  !l.inclusive && l.sport !== "soccer";

export function flipLeg(slip: SlipLeg[], key: string): SlipLeg[] {
  return slip.map((l) =>
    l.key === key && canFlip(l)
      ? { ...l, side: l.side === "over" ? "under" : "over" }
      : l,
  );
}

export function legPrice(l: SlipLeg) {
  return l.side === "over" ? l.over : l.under;
}

/**
 * Whether a FanDuel line is still current enough to add to a lay. Props are fetched on a schedule
 * that tightens toward tip (every 6h until 8h out, every 2h, then every 30 min in the last 2h), so
 * "current" follows it: the newest quote within 7h, 3h or 1h, each one fetch gap plus an hour.
 * create_member_prop_lay applies the same windows when the lay is saved.
 */
export function layLineCurrent(
  observedAt: string | null | undefined,
  tipoff: string,
  now: number,
) {
  const t = Date.parse(observedAt || "");
  const tip = Date.parse(tipoff);
  if (
    !Number.isFinite(t) ||
    !Number.isFinite(tip) ||
    tip <= now ||
    t > now + 5 * 60000
  )
    return false;
  const ahead = tip - now;
  const hours = ahead > 8 * 3600000 ? 7 : ahead > 2 * 3600000 ? 3 : 1;
  return now - t <= hours * 3600000;
}

export function legClosed(l: SlipLeg, now: number) {
  const t = Date.parse(l.tipoff);
  const expiry = l.expiresAt === undefined ? Infinity : Date.parse(l.expiresAt);
  return (
    !Number.isFinite(t) || t <= now || Number.isNaN(expiry) || expiry <= now
  );
}

const toDecimal = (american: number) =>
  american > 0 ? 1 + american / 100 : 1 + 100 / Math.abs(american);
const toAmerican = (decimal: number) =>
  decimal >= 2
    ? Math.round((decimal - 1) * 100)
    : Math.round(-100 / (decimal - 1));

/**
 * The combined price of the open legs, as a plain multiplication of each leg's quoted price.
 * Null when fewer than two legs are open or any open leg has no price: a combined number is
 * never guessed. Books price correlated legs differently, so this is a reference, not a quote.
 */
export function combinedPrice(slip: SlipLeg[], now: number): number | null {
  const open = slip.filter((l) => !legClosed(l, now));
  if (open.length < 2) return null;
  let d = 1;
  for (const l of open) {
    const p = legPrice(l);
    if (p == null || !Number.isFinite(p) || p === 0) return null;
    d *= toDecimal(p);
  }
  return toAmerican(d);
}

export const fmtOdds = (p: number | null) =>
  p == null ? "—" : p > 0 ? `+${p}` : String(p);

export const sleeperMarkets = {
  player_reception_yds: ["REC YDS", "receiving yards"],
  player_pass_yds: ["PASS YDS", "passing yards"],
  player_rush_yds: ["RUSH YDS", "rushing yards"],
  player_receptions: ["REC", "receptions"],
} as const;
export function inclusiveCopy(l: SlipLeg) {
  const metric = Object.values(sleeperMarkets).find(
    ([abbr]) => abbr === l.stat,
  );
  return l.player + " " + l.line + "+ " + (metric?.[1] ?? l.stat);
}

/** Plain text for copying or sharing the slip. */
export function slipText(slip: SlipLeg[], now: number) {
  const open = slip.filter((l) => !legClosed(l, now));
  const lines = open.map((l) =>
    l.inclusive
      ? inclusiveCopy(l)
      : `• ${l.player} ${l.side === "over" ? "over" : "under"} ${l.line} ${l.stat} (${l.sport ? `${l.sport.toUpperCase()} · ` : ""}${l.game}) ${fmtOdds(legPrice(l))}`,
  );
  return [
    `My lay · ${open.length} ${open.length === 1 ? "leg" : "legs"}`,
    ...lines,
    "Built on Vegas Quant. Research, not a wager confirmation. 21+.",
  ].join("\n");
}

const isNum = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);
const isPrice = (v: unknown) => v === null || isNum(v);
const isStr = (v: unknown, max = 200): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= max;

/** Read a stored slip, keeping only well-formed legs. */
export function parseSlip(raw: string | null): SlipLeg[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: SlipLeg[] = [];
  for (const v of data.slice(0, SLIP_MAX + TICKET_MAX)) {
    if (!v || typeof v !== "object") continue;
    const l = v as Record<string, unknown>;
    const sport = l.sport ?? "nba";
    if (
      sport !== "nba" &&
      sport !== "nhl" &&
      sport !== "nfl" &&
      sport !== "soccer"
    )
      continue;
    // Soccer legs are over-only, priced, and name their book.
    if (
      sport === "soccer" &&
      (l.side !== "over" ||
        !isNum(l.over) ||
        !isStr(l.book, 20) ||
        !(SOCCER_BOOKS as readonly unknown[]).includes(l.book))
    )
      continue;
    const market = typeof l.key === "string" ? l.key.split("|")[1] : "";
    const expiry = l.expiresAt;
    const inclusive = l.inclusive === true;
    if (slipFull(out, inclusive)) continue;
    if (
      inclusive &&
      (sport !== "nfl" ||
        l.side !== "over" ||
        l.over !== null ||
        l.under !== null ||
        !Number.isInteger(l.line) ||
        Number(l.line) < 1 ||
        !Object.hasOwn(sleeperMarkets, market) ||
        sleeperMarkets[market as keyof typeof sleeperMarkets][0] !== l.stat)
    )
      continue;
    if (
      sport !== "nba" &&
      (!isStr(expiry, 40) || !Number.isFinite(Date.parse(expiry)))
    )
      continue;
    if (
      isStr(l.key) &&
      isStr(l.player, 80) &&
      typeof l.athleteId === "string" &&
      l.athleteId.length <= 20 &&
      (sport === "nba"
        ? l.stat === "PTS" || l.stat === "REB"
        : inclusive ||
          (typeof l.stat === "string" && propStat(sport, market) === l.stat)) &&
      isNum(l.line) &&
      (l.side === "over" || l.side === "under") &&
      isPrice(l.over) &&
      isPrice(l.under) &&
      isStr(l.game, sport === "nba" ? 40 : 110) &&
      isStr(l.tipoff, 40) &&
      isStr(l.addedAt, 40) &&
      !hasLeg(out, l.key)
    )
      out.push({
        key: l.key,
        ...(inclusive ? { inclusive: true as const } : {}),
        player: l.player,
        athleteId: l.athleteId,
        ...(sport !== "nba" && typeof expiry === "string"
          ? { sport, expiresAt: expiry }
          : {}),
        ...(sport === "nba" && isStr(expiry, 40) ? { expiresAt: expiry } : {}),
        ...(sport === "nba" &&
        isStr(l.observedAt, 40) &&
        Number.isFinite(Date.parse(l.observedAt))
          ? { observedAt: l.observedAt }
          : {}),
        stat: l.stat as string,
        line: l.line,
        side: l.side,
        over: l.over as number | null,
        under: l.under as number | null,
        game: l.game,
        tipoff: l.tipoff,
        addedAt: l.addedAt,
        ...(sport === "soccer" ? { book: l.book as string } : {}),
      });
  }
  return out;
}

/**
 * What the server needs to rebuild each open leg from the current quote (FanDuel; for soccer, the
 * best current book). Prices are never sent.
 */
export function saveRequest(slip: SlipLeg[], now: number) {
  if (slip.some((l) => l.inclusive && !legClosed(l, now))) return [];
  return slip
    .filter((l) => !legClosed(l, now))
    .map((l) => {
      const [gameId, market] = l.key.split("|");
      return {
        game_id: gameId,
        ...(l.sport && l.sport !== "nba" ? { sport: l.sport } : {}),
        market:
          market || (l.stat === "PTS" ? "player_points" : "player_rebounds"),
        player: l.player,
        athlete_id: l.athleteId || null,
        line: l.line,
        side: l.side,
      };
    });
}

/** A default name for a saved lay: its size and the first game's Eastern date. */
export function defaultLayTitle(slip: SlipLeg[], now: number) {
  const open = slip.filter((l) => !legClosed(l, now));
  const first = open.map((l) => l.tipoff).sort()[0];
  const day = first
    ? new Date(first).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "America/New_York",
      })
    : "";
  return `${open.length}-leg lay${day ? ` · ${day}` : ""}`;
}

/** A saved lay as stored on the account (server-built snapshot). */
export type SavedLeg = {
  game_id: string;
  game: string;
  tipoff: string;
  player: string;
  athlete_id: string | null;
  sport?: PropSport;
  market: string;
  line: number;
  side: SlipSide;
  price: number | null;
  /** The book the price was saved from ("FanDuel" for every sport but soccer). */
  book?: string;
  quoted_at: string;
};
export type SavedLay = {
  id: string;
  title: string;
  legs: SavedLeg[];
  first_tipoff: string;
  created_at: string;
};

/** Combined price of a saved lay at the prices quoted when it was saved; null if any is missing. */
export function savedPrice(legs: SavedLeg[]): number | null {
  if (legs.length < 2) return null;
  let d = 1;
  for (const l of legs) {
    if (l.price == null || !Number.isFinite(l.price) || l.price === 0)
      return null;
    d *= toDecimal(l.price);
  }
  return toAmerican(d);
}

export const SAVED_LAYS_EVENT = "vq-prop-lays-changed";

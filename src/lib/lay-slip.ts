/**
 * The Build a Lay slip: legs a member picks from the Prop Finder, kept on their device.
 * Pure helpers so the rules are testable: one leg per player and stat, legs close at tip-off,
 * and anything read back from storage is validated before it is shown.
 */

export const PROP_MARKETS = {
  nba: { player_points: "PTS", player_rebounds: "REB" },
  nhl: { player_points: "PTS", player_goals: "GOALS" },
  nfl: {
    player_pass_yds: "PASS YDS",
    player_rush_yds: "RUSH YDS",
    player_reception_yds: "REC YDS",
  },
} as const;

export type PropSport = keyof typeof PROP_MARKETS;

export function propStat(sport: PropSport, market: string): string | undefined {
  const markets: Readonly<Record<string, string>> = PROP_MARKETS[sport];
  return Object.hasOwn(markets, market) ? markets[market] : undefined;
}

export type SlipSide = "over" | "under";

export type SlipLeg = {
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
};

export const SLIP_MAX = 12;

export const slipStorageKey = (owner: string) =>
  `vq-lay-slip-v1:${owner || "guest"}`;

/** A leg's family: the same player and stat may appear only once on a slip. */
const family = (l: Pick<SlipLeg, "player" | "stat" | "sport">) =>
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
  const rest = slip.filter((l) => family(l) !== family(leg));
  if (rest.length >= SLIP_MAX) return slip;
  return [...rest, leg];
}

export function removeLeg(slip: SlipLeg[], key: string) {
  return slip.filter((l) => l.key !== key);
}

export function flipLeg(slip: SlipLeg[], key: string): SlipLeg[] {
  return slip.map((l) =>
    l.key === key ? { ...l, side: l.side === "over" ? "under" : "over" } : l,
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

/** Plain text for copying or sharing the slip. */
export function slipText(slip: SlipLeg[], now: number) {
  const open = slip.filter((l) => !legClosed(l, now));
  const lines = open.map(
    (l) =>
      `• ${l.player} ${l.side === "over" ? "over" : "under"} ${l.line} ${l.stat} (${l.sport ? `${l.sport.toUpperCase()} · ` : ""}${l.game}) ${fmtOdds(legPrice(l))}`,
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
  for (const v of data.slice(0, SLIP_MAX)) {
    if (!v || typeof v !== "object") continue;
    const l = v as Record<string, unknown>;
    const sport = l.sport ?? "nba";
    if (sport !== "nba" && sport !== "nhl" && sport !== "nfl") continue;
    const market = typeof l.key === "string" ? l.key.split("|")[1] : "";
    const expiry = l.expiresAt;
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
        : typeof l.stat === "string" && propStat(sport, market) === l.stat) &&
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
        player: l.player,
        athleteId: l.athleteId,
        ...(sport !== "nba" && typeof expiry === "string"
          ? { sport, expiresAt: expiry }
          : {}),
        ...(sport === "nba" && isStr(l.observedAt, 40) && Number.isFinite(Date.parse(l.observedAt))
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
      });
  }
  return out;
}

/** What the server needs to rebuild each open leg from FanDuel's current quote. Prices are never sent. */
export function saveRequest(slip: SlipLeg[], now: number) {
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
  sport?: PropSport | "soccer";
  book?: string;
  market: string;
  line: number;
  side: SlipSide;
  price: number | null;
  quoted_at: string;
};
export type SavedLay = {
  id: string;
  title: string;
  legs: SavedLeg[];
  first_tipoff: string;
  created_at: string;
};

export function savedLegBook(leg: SavedLeg): "FanDuel" | "DraftKings" | null {
  if (leg.book === "FanDuel" || leg.book === "DraftKings") return leg.book;
  return leg.book == null && leg.sport !== "soccer" ? "FanDuel" : null;
}

export function savedLayBook(legs: SavedLeg[]): "FanDuel" | "DraftKings" | null {
  const book = legs.length ? savedLegBook(legs[0]) : null;
  return book && legs.every(leg => savedLegBook(leg) === book) ? book : null;
}

/** Combined price of a saved lay at the prices quoted when it was saved; null if any is missing. */
export function savedPrice(legs: SavedLeg[]): number | null {
  if (legs.length < 2 || !savedLayBook(legs)) return null;
  let d = 1;
  for (const l of legs) {
    if (l.price == null || !Number.isFinite(l.price) || l.price === 0)
      return null;
    d *= toDecimal(l.price);
  }
  return toAmerican(d);
}

export const SAVED_LAYS_EVENT = "vq-prop-lays-changed";

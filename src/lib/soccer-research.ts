/** Supported full-match markets. Booking points have a different settlement contract. */
export const soccerTotalMarkets = {
  totals: "Match goals",
  alternate_totals: "Match goals",
  alternate_totals_corners: "Match corners",
  alternate_totals_cards: "Match cards",
  player_shots_on_target: "Player shots on target",
} as const;

type Outcome = {
  name: string;
  description?: string;
  point?: number;
  price: number;
};

/** Why outcomes were left out of a market's quotes. Counts only: no prices, names or players. */
export type SoccerQuoteDiagnostics = {
  outcomes: number;
  over: number;
  under: number;
  /** Distinct (player, line) pairs seen among usable Over/Under outcomes. */
  lines: number;
  /** Lines with exactly one Over and one Under: the quotes kept. */
  paired: number;
  /** Lines with an Over or an Under but not exactly one of each. */
  unpaired: number;
  rejected: { name: number; point: number; price: number; player: number };
  /** Lines carrying more than one Over (or Under). Each side is compared by price only, never reported. */
  duplicates: { overLines: number; underLines: number; samePrice: number; differentPrice: number; maxPerSide: number };
};

const fieldName = /^[a-z][a-z0-9_]{0,31}$/;

/** Field names (never values) each raw outcome carries, e.g. {"name,point,price": 40}. At most 8 shapes. */
export function soccerOutcomeShapes(outcomes: unknown[]) {
  const shapes: Record<string, number> = {};
  for (const outcome of outcomes) {
    const keys = outcome !== null && typeof outcome === "object" ? Object.keys(outcome).sort() : [];
    let shape = keys.map(key => fieldName.test(key) ? key : "?").join(",") || "none";
    if (!(shape in shapes) && Object.keys(shapes).length >= 8) shape = "other";
    shapes[shape] = (shapes[shape] ?? 0) + 1;
  }
  return shapes;
}

function totalQuotes(market: string, outcomes: Outcome[], cardUnit?: "count" | "booking_points") {
  const diagnostics: SoccerQuoteDiagnostics = {
    outcomes: outcomes.length, over: 0, under: 0, lines: 0, paired: 0, unpaired: 0,
    rejected: { name: 0, point: 0, price: 0, player: 0 },
    duplicates: { overLines: 0, underLines: 0, samePrice: 0, differentPrice: 0, maxPerSide: 0 },
  };
  if (!Object.hasOwn(soccerTotalMarkets, market)) return { quotes: [], diagnostics };
  if (market === "alternate_totals_cards" && cardUnit !== "count") return { quotes: [], diagnostics };
  const key = market as keyof typeof soccerTotalMarkets;
  const lines = new Map<string, { player: string | null; line: number; over: number[]; under: number[] }>();
  for (const { name, description, point, price } of outcomes) {
    if (name !== "Over" && name !== "Under") { diagnostics.rejected.name++; continue; }
    if (point === undefined || !Number.isFinite(point) || point <= 0 || !Number.isInteger(point * 2)) {
      diagnostics.rejected.point++;
      continue;
    }
    if (!Number.isSafeInteger(price) || Math.abs(price) < 100) { diagnostics.rejected.price++; continue; }
    const player = description?.trim() || null;
    if ((key === "player_shots_on_target") !== Boolean(player)) { diagnostics.rejected.player++; continue; }
    diagnostics[name === "Over" ? "over" : "under"]++;
    const identity = JSON.stringify([player, point]);
    const row = lines.get(identity) ?? { player, line: point, over: [], under: [] };
    row[name === "Over" ? "over" : "under"].push(price);
    lines.set(identity, row);
  }
  const quotes = [...lines.values()].flatMap(({ player, line, over, under }) =>
    over.length === 1 && under.length === 1
      ? [{ market: key, label: soccerTotalMarkets[key], player, line, over: over[0], under: under[0] }]
      : [],
  );
  for (const { over, under } of lines.values()) {
    for (const [side, prices] of [["overLines", over], ["underLines", under]] as const) {
      diagnostics.duplicates.maxPerSide = Math.max(diagnostics.duplicates.maxPerSide, prices.length);
      if (prices.length < 2) continue;
      diagnostics.duplicates[side]++;
      diagnostics.duplicates[new Set(prices).size === 1 ? "samePrice" : "differentPrice"]++;
    }
  }
  diagnostics.lines = lines.size;
  diagnostics.paired = quotes.length;
  diagnostics.unpaired = lines.size - quotes.length;
  return { quotes, diagnostics };
}

export function soccerTotalQuotes(market: string, outcomes: Outcome[], cardUnit?: "count" | "booking_points") {
  return totalQuotes(market, outcomes, cardUnit).quotes;
}

/** Input contains final regulation scores only. Pass null when regulation is unverified. */
type MatchResult = {
  id: string;
  kickoff: string;
  regulation: { scored: number; conceded: number } | null;
};

export function soccerRecentForm(results: MatchResult[], before: string) {
  const cutoff = Date.parse(before);
  const seen = new Set<string>();
  const lastFive = results
    .filter(({ kickoff, regulation }) =>
      Date.parse(kickoff) < cutoff && regulation !== null &&
      [regulation.scored, regulation.conceded].every(n => Number.isSafeInteger(n) && n >= 0),
    )
    .sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff))
    .filter(({ id }) => {
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .slice(0, 5)
    .flatMap(({ id, regulation }) => regulation ? [{ id, ...regulation }] : []);
  const sampleSize = lastFive.length;
  if (!sampleSize) return null;
  const totals = lastFive.map(({ scored, conceded }) => scored + conceded);
  return {
    lastFive,
    sampleSize,
    goalsPerMatch: totals.reduce((sum, goals) => sum + goals, 0) / sampleSize,
    goalsConcededPerMatch: lastFive.reduce((sum, match) => sum + match.conceded, 0) / sampleSize,
    over15: totals.filter(goals => goals >= 2).length / sampleSize,
    over25: totals.filter(goals => goals >= 3).length / sampleSize,
  };
}

/**
 * Goals plus a second family. On Dec 5 FanDuel's alternate corners carried two unlabelled Overs and
 * Unders on 12 of 13 lines (exact pairing refuses them) and its cards market was unavailable, so the
 * pilot can also read DraftKings. Each quote keeps the book it came from.
 */
const pilotMarkets = [
  ["totals", "match_goals"],
  ["alternate_totals_corners", "match_corners"],
  ["alternate_totals_cards", "match_cards"],
] as const;

/** Pilot sportsbooks: vendor key → stored book name. FanDuel is the default. */
export const soccerPilotBooks = { fanduel: "FanDuel", draftkings: "DraftKings" } as const;
export type SoccerPilotBook = keyof typeof soccerPilotBooks;

/**
 * Pilot-only card-unit check. The vendor does not label the unit, so a card-count line is accepted
 * only when every line is at most 15: booking-point lines (10 per yellow, 25 per red) run far higher.
 * This is an inference, not source verification; release still needs the unit confirmed.
 */
const cardCountMaxLine = 15;

type PilotMarket = (typeof pilotMarkets)[number][1];
type PilotBatch = {
  market: PilotMarket;
  observedAt: string;
  quotes: { line: number; over_price: number; under_price: number; card_unit?: "count" }[];
  /** Sanitized: whether the vendor sent the market, which timestamp dated it, and outcome counts. */
  diagnostics: SoccerQuoteDiagnostics & {
    present: boolean; timestamp: "market" | "book";
    /** Field names of the market object and its outcomes: what could tell duplicate outcomes apart. */
    marketFields: string[]; outcomeShapes: Record<string, number>;
    /** Cards only: "count" when every line passed the card-count check, else "unverified" (nothing kept). */
    cardUnit?: "count" | "unverified";
  };
};

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
}

/**
 * Validate every market before storing any. A present market must be dated and fresh. An absent
 * market is stored as an empty batch (withdrawing old lines) only when the book snapshot is dated;
 * with no dated snapshot it is skipped, never stored and never allowed to block the others.
 */
export function prepareSoccerPilotBatches(book: { last_update?: unknown; markets: unknown[] }, now: number) {
  const batches: PilotBatch[] = [];
  const skipped: PilotMarket[] = [];
  for (const [vendor, market] of pilotMarkets) {
    const matches = book.markets.map(record).filter(item => item.key === vendor);
    if (matches.length > 1) return { ok: false, market, reason: "duplicate_market" } as const;
    const item = matches[0];
    if (!item && (typeof book.last_update !== "string" || !Number.isFinite(Date.parse(book.last_update)))) {
      skipped.push(market);
      continue;
    }
    const timestamp = item?.last_update ?? book.last_update;
    const dated = item?.last_update !== undefined ? "market" : "book";
    const observed = typeof timestamp === "string" ? Date.parse(timestamp) : NaN;
    if (!Number.isFinite(observed)) return { ok: false, market, reason: "timestamp_unverified" } as const;
    if (observed > now) return { ok: false, market, reason: "timestamp_in_future" } as const;
    if (observed < now - 3 * 3600000) return { ok: false, market, reason: "timestamp_stale" } as const;
    if (item && !Array.isArray(item.outcomes)) return { ok: false, market, reason: "invalid_outcomes" } as const;
    const outcomes = (item?.outcomes as unknown[] | undefined ?? []).map(record).flatMap(outcome =>
      typeof outcome.name === "string" && typeof outcome.price === "number" &&
      typeof outcome.point === "number" &&
      (outcome.description === undefined || typeof outcome.description === "string")
        ? [{ name: outcome.name, price: outcome.price, point: outcome.point, description: outcome.description }]
        : [],
    );
    if (item && outcomes.length !== (item.outcomes as unknown[]).length)
      return { ok: false, market, reason: "invalid_outcomes" } as const;
    const cards = vendor === "alternate_totals_cards";
    const counted = cards && outcomes.every(({ point }) => point <= cardCountMaxLine);
    const checked = totalQuotes(vendor, outcomes, counted ? "count" : undefined);
    const quotes = checked.quotes.map(line => ({
      line: line.line, over_price: line.over, under_price: line.under,
      ...(cards ? { card_unit: "count" as const } : {}),
    }));
    batches.push({
      market, observedAt: new Date(observed).toISOString(), quotes,
      diagnostics: {
        present: Boolean(item), timestamp: dated, ...checked.diagnostics,
        marketFields: item ? Object.keys(item).sort().map(key => fieldName.test(key) ? key : "?").slice(0, 16) : [],
        outcomeShapes: soccerOutcomeShapes((item?.outcomes as unknown[] | undefined) ?? []),
        ...(cards ? { cardUnit: counted ? "count" as const : "unverified" as const } : {}),
      },
    });
  }
  return { ok: true, batches, skipped } as const;
}

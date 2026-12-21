import { impliedProbability } from "./intelligence";
import { safeSource } from "./research-hub";

export const historyHours = 72;
export const quoteAgeMinutes = 30;
export const bookWindowMinutes = 15;
export const fearSports = ["nfl", "nba", "nhl", "ncaab"] as const;
export type FearSport = (typeof fearSports)[number];
export type FearEvent = {
  id: string;
  sport: FearSport;
  home: string;
  away: string;
  start: string;
  tbd: boolean;
};
export type FearRow = {
  id: string;
  game_id: string;
  kind: string;
  provider: string;
  source: string;
  observed_at: string | null;
  recorded_at: string;
  payload: Record<string, unknown>;
};
export type FearQuote = {
  id: string;
  providerEvent: string;
  provider: string;
  book: string;
  market: string;
  selection: string;
  player: string;
  line: number | null;
  odds: number;
  observed: number;
  received: number;
  source: string;
};
export const markets: Record<string, string> = {
  h2h: "Moneyline",
  spreads: "Spread",
  totals: "Total",
  player_points: "Player points",
  player_rebounds: "Player rebounds",
  player_assists: "Player assists",
  player_threes: "Player threes",
  player_points_rebounds_assists: "Player points + rebounds + assists",
};
export const marketKeys = (sport: FearSport) =>
  sport === "nba" ? Object.keys(markets) : ["h2h", "spreads", "totals"];
const str = (x: unknown) => (typeof x === "string" ? x.trim() : "");
const key = (...parts: unknown[]) => JSON.stringify(parts);
const minute = 60_000;

export function fearSource(value: unknown) {
  const safe = safeSource(value);
  if (!safe) return null;
  const url = new URL(safe);
  url.search = "";
  url.hash = "";
  return url.href;
}

export function fearEvidence(event: FearEvent, rows: FearRow[], now: number) {
  const supported = marketKeys(event.sport);
  const snapshots = new Map<string, Map<number, FearQuote[]>>();
  const eventIds = new Set<string>();
  let excluded = 0;
  for (const row of rows) {
    const p = row.payload;
    const market = str(p.market),
      book = str(p.book),
      provider = str(row.provider);
    if (row.game_id !== event.id || !supported.includes(market)) continue;
    const prop = market.startsWith("player_");
    if (row.kind !== (prop ? "prop" : "odds")) continue;
    const providerEvent = str(p.event_id),
      source = fearSource(row.source);
    const observed = Date.parse(row.observed_at || ""),
      received = Date.parse(row.recorded_at);
    if (
      !providerEvent ||
      !source ||
      !book ||
      !provider ||
      !Array.isArray(p.outcomes) ||
      !Number.isFinite(observed) ||
      observed > now ||
      observed < now - historyHours * 60 * minute ||
      !Number.isFinite(received) ||
      received > now ||
      observed >= Date.parse(event.start)
    ) {
      excluded++;
      continue;
    }
    // The NBA collector labels game lines and props separately, but both use
    // the same Odds API event IDs. Keep the original label on every quote.
    const namespace =
      event.sport === "nba" && provider === "The Odds API NBA props"
        ? "The Odds API NBA"
        : provider;
    eventIds.add(key(namespace, providerEvent));
    const quotes: FearQuote[] = [];
    const choices = new Set<string>();
    let invalid = false;
    for (const value of p.outcomes) {
      const outcome = (value || {}) as Record<string, unknown>;
      const selection = str(outcome.name),
        player = prop ? str(outcome.description) : "";
      const line = market === "h2h" ? null : outcome.point;
      const odds = outcome.price;
      const side =
        prop || market === "totals"
          ? selection === "Over" || selection === "Under"
          : selection === event.home || selection === event.away;
      const choice = key(selection, player);
      if (
        !side ||
        (prop && !player) ||
        (market !== "h2h" &&
          (typeof line !== "number" || !Number.isFinite(line))) ||
        (market === "h2h" && outcome.point != null) ||
        typeof odds !== "number" ||
        !Number.isInteger(odds) ||
        Math.abs(odds) < 100 ||
        Math.abs(odds) > 100000 ||
        choices.has(choice)
      ) {
        invalid = true;
        break;
      }
      choices.add(choice);
      quotes.push({
        id: row.id,
        providerEvent,
        provider,
        book,
        market,
        selection,
        player,
        line: line as number | null,
        odds,
        observed,
        received,
        source,
      });
    }
    const streamKey = key(provider, providerEvent, book, market);
    const stream = snapshots.get(streamKey) || new Map<number, FearQuote[]>();
    const old = stream.get(observed);
    if (
      invalid ||
      (old &&
        key(
          old.map((q) => key(q.selection, q.player, q.line, q.odds)).sort(),
        ) !==
          key(
            quotes
              .map((q) => key(q.selection, q.player, q.line, q.odds))
              .sort(),
          ))
    ) {
      excluded++;
      stream.set(observed, []);
    } else if (!old || (old.length && received < old[0].received)) {
      stream.set(observed, quotes);
    }
    snapshots.set(streamKey, stream);
  }

  const tapes = [];
  const comparable = new Map<string, FearQuote[]>();
  // Reject ambiguous provider-event mappings rather than splice separate games.
  if (eventIds.size > 1)
    return { tapes: [], dispersion: [], excluded, ambiguous: true };
  for (const snapshotsByTime of snapshots.values()) {
    const times = [...snapshotsByTime.keys()].sort((a, b) => a - b);
    const latest = snapshotsByTime.get(times[times.length - 1]) || [];
    for (const quote of latest) {
      const history = times.flatMap((time) =>
        (snapshotsByTime.get(time) || []).filter(
          (q) => q.selection === quote.selection && q.player === quote.player,
        ),
      );
      const first = history[0];
      tapes.push({
        first,
        latest: quote,
        history,
        observations: history.length,
        stale: now - quote.observed > quoteAgeMinutes * minute,
      });
      if (now - quote.observed > quoteAgeMinutes * minute) continue;
      const group = key(
        quote.provider,
        quote.providerEvent,
        quote.market,
        quote.selection,
        quote.player,
        quote.line,
      );
      const offers = comparable.get(group) || [];
      offers.push(quote);
      comparable.set(group, offers);
    }
  }
  const dispersion = [...comparable.values()].flatMap((offers) => {
    const newest = Math.max(...offers.map((q) => q.observed));
    const quotes = offers
      .filter((q) => newest - q.observed <= bookWindowMinutes * minute)
      .sort((a, b) => impliedProbability(a.odds) - impliedProbability(b.odds));
    return quotes.length >= 2
      ? [{ quotes, low: quotes[0], high: quotes[quotes.length - 1] }]
      : [];
  });
  return { tapes, dispersion, excluded, ambiguous: false };
}

type Tape = ReturnType<typeof fearEvidence>["tapes"][number];

/** One latest change per selection. Require both endpoints inside the recency
 * window. A repeated unchanged quote must not revive yesterday's move. */
export function pressureActivity(
  tapes: Tape[],
  home: string,
  now: number,
  partial: boolean,
) {
  const recent = tapes.filter(
    (t) => !t.stale && now - t.latest.observed <= quoteAgeMinutes * minute,
  );
  const moves = recent
    .flatMap(({ history }) => {
      const points = history.filter(
        (p) => now - p.observed <= quoteAgeMinutes * minute,
      );
      for (let i = points.length - 1; i > 0; i--) {
        const to = points[i],
          from = points[i - 1];
        if (to.line === from.line && to.odds === from.odds) continue;
        const shift =
          to.line !== null && from.line !== null ? to.line - from.line : 0;
        const group = key(
          to.provider,
          to.providerEvent,
          to.market,
          to.player,
          to.selection,
          Math.sign(shift),
        );
        return [{ to, from, shift, group, points: points.slice(0, i + 1) }];
      }
      return [];
    })
    .sort((a, b) => b.to.observed - a.to.observed);
  // Coordinated line moves are descriptive only. Never infer stake flow from a price.
  const signals = new Set<string>();
  if (!partial)
    for (const move of moves) {
      if (
        move.shift &&
        moves.some(
          (m) =>
            m.group === move.group &&
            m.to.book !== move.to.book &&
            Math.abs(m.to.observed - move.to.observed) <=
              bookWindowMinutes * minute,
        )
      )
        signals.add(move.group);
    }
  // Orient spreads to the home side and count a shared total only once per book/player.
  const changes = new Map<string, number>();
  for (const { to, shift } of moves) {
    if (!shift) continue;
    const k = key(to.book, to.market, to.player);
    if (!changes.has(k) || to.selection === home || to.selection === "Over")
      changes.set(
        k,
        to.market === "spreads" && to.selection !== home ? -shift : shift,
      );
  }
  const units = new Set(moves.filter((m) => m.shift).map((m) => m.to.market));
  const average =
    changes.size && units.size === 1
      ? [...changes.values()].reduce((a, b) => a + b, 0) / changes.size
      : null;
  return {
    moves,
    signals,
    average,
    unit: [...units][0],
    books: new Set(recent.map((t) => t.latest.book)).size,
    latest: tapes.reduce((n, t) => Math.max(t.latest.observed, n), 0),
  };
}

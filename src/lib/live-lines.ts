/**
 * In-game lines for the live board (Mike, Dec 12: "live lines should pop up and be easy to see like
 * a FanDuel page"). live_quotes holds each book's latest in-play spread, total and moneyline per
 * ESPN game, written by the live-sync collector; this picks what a live card shows: the main line
 * most books agree on, the best price at it, and which way that price just moved. Sportsbook
 * prices only, never a pick. Old or suspended quotes are not shown as live prices.
 */

export type LiveSide = "away" | "home" | "draw" | "over" | "under";
export type LiveMarket = "h2h" | "spreads" | "totals";
export type LiveOutcome = {
  side: LiveSide;
  point: number | null;
  price: number;
};
export type LiveQuoteRow = {
  game_id: string;
  book: string;
  market: LiveMarket;
  outcomes: LiveOutcome[];
  prev_outcomes: LiveOutcome[] | null;
  suspended: boolean;
  observed_at: string;
  changed_at: string;
};
/** A quote older than this is not a live price any more. */
export const LIVE_MAX_AGE = 3 * 60000;
/** How long a move arrow stays up after the price changes. */
export const MOVE_WINDOW = 2 * 60000;

export type LiveCell = {
  price: number;
  point: number | null;
  book: string;
  /** 1: the price got longer (pays more), -1: shorter, 0: no recent move. */
  move: -1 | 0 | 1;
  /** When the move happened, so the card can flash once per change. */
  movedAt: number | null;
};
export type LiveMarketBoard = {
  cells: Partial<Record<LiveSide, LiveCell>>;
  /** Every fresh book has this market suspended (common right after a score). */
  suspended: boolean;
};
export type LiveLines = {
  spread: LiveMarketBoard | null;
  total: LiveMarketBoard | null;
  money: LiveMarketBoard | null;
  books: number;
  /** The newest quote time behind the board. */
  at: number;
};

/** American price as decimal odds. */
export const decimalOf = (price: number) =>
  price > 0 ? 1 + price / 100 : 1 + 100 / Math.abs(price);

const fresh = (r: LiveQuoteRow, now: number) => {
  const t = Date.parse(r.observed_at);
  return Number.isFinite(t) && t <= now + 60000 && now - t <= LIVE_MAX_AGE;
};

/** The point most books hang this market on, keyed by `anchor` (home spread, or the total). */
function consensus(rows: LiveQuoteRow[], anchor: LiveSide): number | null {
  const count = new Map<number, number>();
  for (const r of rows) {
    const p = r.outcomes.find((o) => o.side === anchor)?.point;
    if (typeof p === "number") count.set(p, (count.get(p) ?? 0) + 1);
  }
  let best: number | null = null;
  let n = 0;
  // Ties go to the smaller number, so the pick is stable between refreshes.
  for (const [p, c] of count)
    if (c > n || (c === n && best !== null && Math.abs(p) < Math.abs(best))) {
      best = p;
      n = c;
    }
  return best;
}

function board(
  rows: LiveQuoteRow[],
  sides: LiveSide[],
  now: number,
  anchor: LiveSide | null,
): LiveMarketBoard | null {
  if (!rows.length) return null;
  const open = rows.filter((r) => !r.suspended && r.outcomes.length);
  if (!open.length) return { cells: {}, suspended: true };
  const line = anchor ? consensus(open, anchor) : null;
  if (anchor && line === null) return null;
  const cells: LiveMarketBoard["cells"] = {};
  for (const side of sides) {
    let best: LiveCell | null = null;
    for (const r of open) {
      const o = r.outcomes.find((x) => x.side === side);
      if (!o) continue;
      // Spreads: the away point mirrors the home one. Totals: both sides share the point.
      if (anchor) {
        const want =
          anchor === "home" && side === "away" ? -(line as number) : line;
        if (o.point !== want) continue;
      }
      if (best && decimalOf(o.price) <= decimalOf(best.price)) continue;
      const before = r.prev_outcomes?.find(
        (x) => x.side === side && x.point === o.point,
      );
      const changed = Date.parse(r.changed_at);
      const recent = Number.isFinite(changed) && now - changed <= MOVE_WINDOW;
      const move: LiveCell["move"] =
        recent && before && before.price !== o.price
          ? decimalOf(o.price) > decimalOf(before.price)
            ? 1
            : -1
          : 0;
      best = {
        price: o.price,
        point: o.point,
        book: r.book,
        move,
        movedAt: move ? changed : null,
      };
    }
    if (best) cells[side] = best;
  }
  return Object.keys(cells).length ? { cells, suspended: false } : null;
}

/** The live card's lines for one game, from that game's rows; null when nothing fresh is posted. */
export function liveLines(
  rows: LiveQuoteRow[],
  gameId: string,
  now: number,
): LiveLines | null {
  const mine = rows.filter((r) => r.game_id === gameId && fresh(r, now));
  if (!mine.length) return null;
  const of = (m: LiveMarket) => mine.filter((r) => r.market === m);
  const out: LiveLines = {
    spread: board(of("spreads"), ["away", "home"], now, "home"),
    total: board(of("totals"), ["over", "under"], now, "over"),
    money: board(of("h2h"), ["away", "draw", "home"], now, null),
    books: new Set(mine.map((r) => r.book)).size,
    at: Math.max(...mine.map((r) => Date.parse(r.observed_at))),
  };
  return out.spread || out.total || out.money ? out : null;
}

export const american = (p: number) => (p > 0 ? `+${p}` : String(p));
export const pointText = (p: number | null, signed = true) =>
  p === null ? "" : signed && p > 0 ? `+${p}` : String(p);

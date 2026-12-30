import { BOOK_NAMES } from "../sports-sync/normalize.ts";
type RecordValue = Record<string, unknown>;
const obj = (v: unknown): RecordValue => v && typeof v === "object" ? v as RecordValue : {};
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const timestamp = (v: unknown) => typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;
type Snapshot = { book: string; market: string; outcomes: unknown[] };
/** Diagnostic only. Counts original provider shape compared with the unchanged normalizer output.
 * Never include player names, odds, URL, raw bytes, credentials or unbounded payload in logs.
 */
export function competitionQuoteAudit(event: unknown, snapshots: Snapshot[], markets: string[]) {
  const books = list(obj(event).bookmakers);
  return Object.entries(BOOK_NAMES).flatMap(([key, book]) => markets.map(market => {
    const offeredBooks = books.map(obj).filter(b => b.key === key);
    const offered = offeredBooks.flatMap(b => list(b.markets).map(obj).filter(m => m.key === market));
    const raw = offered.flatMap(m => list(m.outcomes));
    const eligible = offeredBooks.filter(b => !b.suspended_at).flatMap(b =>
      list(b.markets).map(obj).filter(m => m.key === market && !m.suspended_at).flatMap(m =>
        list(m.outcomes).filter(o => !!o && !obj(o).suspended_at &&
          (!market.startsWith("player_") || typeof obj(o).description === "string"))));
    const accepted = snapshots.filter(s => s.book === book && s.market === market).reduce((n,s)=>n+s.outcomes.length,0);
    const providerTimes = offered.map(m=>timestamp(m.last_update)).filter((t): t is string => t !== null).sort();
    return { book, market, providerMarketAt: providerTimes.at(-1) ?? null,
      state: !event ? "event_absent" : !offeredBooks.length ? "book_absent" : !offered.length ? "market_absent" : !raw.length ? "empty_outcomes" : "reported",
      raw: raw.length, accepted, prefilterRejected: raw.length - eligible.length,
      normalizerRejected: Math.max(0, eligible.length - accepted) };
  }));
}

/** Explicit non-secret UTC deadline. Unset, expired, invalid or >24 hours means no diagnostics. */
export function competitionAuditEnabled(until: string | undefined, now: number) {
  if (!until || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(until)) return false;
  const stop = Date.parse(until);
  return Number.isFinite(now) && Number.isFinite(stop) && stop > now && stop <= now + 86400000;
}

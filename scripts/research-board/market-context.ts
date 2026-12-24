import type { Contract } from "../../supabase/functions/result-sync/grade.ts";
import { marketKeys, snapshotPrice, type MarketPrice, type Observation } from "../../supabase/functions/result-sync/prices.ts";
import { breakEven } from "../../src/lib/leg-rules.ts";

type PriceContract = Pick<Contract, "game_id" | "player" | "metric" | "operator" | "threshold">;

/** Compare the selected quote to the immediately preceding snapshot in the same book/market.
 * No interpolation across missing quotes, market switches, duplicate-time disagreement or kickoff.
 * The result measures price, not probability of winning, EV, or sharp-money activity. */
export function marketContext(c: PriceContract, own: MarketPrice, observations: Observation[], at: number, kickoff: string) {
  const end = Math.min(at, Date.parse(kickoff));
  const current = Date.parse(own.observed_at);
  if (!Number.isFinite(end) || !Number.isFinite(current) || current > end || end - current > 7 * 3600000) return null;
  const snapshots = observations.filter(o => {
    const t = Date.parse(o.observed_at || "");
    return o.game_id === c.game_id && o.payload.book === own.book &&
      marketKeys(c.metric).includes(o.payload.market || "") &&
      Number.isFinite(t) && t <= end && t >= end - 7 * 3600000;
  });
  const matching = snapshots.filter(o => Date.parse(o.observed_at!) === current && snapshotPrice(c, o)?.price === own.price);
  const keys = [...new Set(matching.map(o => o.payload.market!))];
  if (keys.length !== 1) return null;
  const market = keys[0];
  const same = snapshots.filter(o => o.payload.market === market);
  const times = [...new Set(same.map(o => Date.parse(o.observed_at!)))].sort((a,b) => b-a);
  if (times[0] !== current || times.length < 2) return null;
  // Every observation at the same timestamp must agree; a missing outcome is not a price.
  const read = (time: number) => {
    const hits = same.filter(o => Date.parse(o.observed_at!) === time).map(o => snapshotPrice(c,o)?.price ?? null);
    return hits.length && hits[0] !== null && hits.every(p => p === hits[0]) ? hits[0] : null;
  };
  const prior = read(times[1]);
  if (read(current) !== own.price || prior === null) return null;
  const delta = breakEven(own.price) - breakEven(prior);
  return {
    book: own.book, market, point: own.point,
    priorPrice: prior, price: own.price,
    priorAt: new Date(times[1]).toISOString(), observedAt: own.observed_at,
    breakEvenChangePoints: Math.round(delta * 100) / 100,
    direction: delta > 0 ? "shortened" as const : delta < 0 ? "lengthened" as const : "unchanged" as const,
  };
}
export type MarketContext = NonNullable<ReturnType<typeof marketContext>>;

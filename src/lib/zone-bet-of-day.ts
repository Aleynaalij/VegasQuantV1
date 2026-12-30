import { layLineCurrent } from "./lay-slip";
import { dealerCard, type DealerPost, type Editorial } from "./dealer-post";
import type { BetOfDay } from "@/components/zone2/zone-daily";

const easternDay = (t: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(t);

/**
 * @deprecated Historical publication comparator only. It does not certify current player availability
 * or quotes, so do not wire this into a live Line of the Day recommendation.
 * Legacy Bet of the Day comparison (Mike, Dec 28: "the best pick from 1 of the games tonight").
 *
 * Chosen only from TheDealer's single plays already published today, for games that have not
 * started and whose price is still open (the card's own slip leg, which exists only while the
 * published FanDuel quote is current). "Best" is the play whose line the player cleared most
 * often in the last 10 games, from the card's own verified game log; ties go to the earlier
 * tip, then the newer post. Nothing is invented and nothing new is published: with no
 * qualifying play the answer is null and the card reads PASS.
 */
export function betOfTheDay(
  posts: DealerPost[],
  publisher: string | undefined,
  picks: Editorial[],
  now = Date.now(),
): BetOfDay | null {
  const today = easternDay(now);
  const ranked = posts.flatMap((post) => {
    const at = Date.parse(post.created_at);
    if (!Number.isFinite(at) || at > now || easternDay(at) !== today) return [];
    const card = dealerCard(post, publisher, picks, now);
    if (card?.variant !== "single_play" || !card.slipLeg || card.form?.length !== 10)
      return [];
    const leg = card.slipLeg;
    const tip = Date.parse(leg.tipoff);
    const price = leg.side === "over" ? leg.over : leg.under;
    // A slip leg can be open while its quote is stale: use the same freshness window as lays.
    if (!Number.isFinite(tip) || tip <= now || price == null || !leg.observedAt) return [];
    if (!layLineCurrent(leg.observedAt, leg.tipoff, now)) return [];
    return [{ post, card, leg, tip, price, hits: card.form.filter((x) => x > 0).length }];
  });
  ranked.sort(
    (a, b) =>
      b.hits - a.hits ||
      a.tip - b.tip ||
      Date.parse(b.post.created_at) - Date.parse(a.post.created_at) ||
      a.post.id.localeCompare(b.post.id),
  );
  const best = ranked[0];
  if (!best) return null;
  const { post, card, leg, price, hits } = best;
  // observedAt was required above.
  const stat = leg.stat === "PTS" ? "Points" : "Rebounds";
  const avg = /· ([\d.]+ (?:PTS|REB)) per game/.exec(card.formNote ?? "")?.[1];
  const key = encodeURIComponent(post.id);
  return {
    matchup: leg.game,
    market: `${leg.player} ${stat.toLowerCase()}`,
    side: `${leg.player} ${leg.side === "over" ? "Over" : "Under"}`,
    line: String(leg.line),
    price,
    book: "FanDuel",
    observedAt: leg.observedAt as string,
    reasoning: `Cleared this line in ${hits} of the last 10 games${avg ? ` · ${avg} per game` : ""}.`,
    researchHref: `/community?sport=${post.sport}&post=${key}#post-${key}`,
    verified: false,
    caveat:
      "Picked from TheDealer’s plays published today by last-10 record. Editorial research, not a validated model edge. Prices can change · 21+",
  };
}

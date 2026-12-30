import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { DealerPost, Editorial } from "../src/lib/dealer-post";
import { betOfTheDay } from "../src/lib/zone-bet-of-day";

// Synthetic players, games and prices only.
const now = Date.parse("2026-12-20T15:00:00Z");
const tip = "2026-12-20T23:30:00Z";

function play(id: string, player: string, line: number, odds: number, made: number[], tipoff = tip, createdAt = "2026-12-20T14:59:45Z") {
  const title = `${player} Over ${line} rebounds`;
  const post: DealerPost = {
    id,
    kind: "talk",
    user_id: "dealer",
    author_name: "TheDealer",
    sport: "nba",
    created_at: createdAt,
    title,
    body: title,
    legs: [`${title} (${odds > 0 ? "+" : ""}${odds} at FanDuel, observed Dec 20 9:59 AM ET)`],
    card: "vq-publication:v1",
  };
  const pick: Editorial = {
    id: "pick-" + id,
    game_id: "game-" + id,
    market: "player_rebounds",
    book: "FanDuel",
    direction: "Over",
    line,
    odds,
    player,
    published_at: createdAt,
    quote_observed_at: "2026-12-20T14:59:00Z",
    expires_at: "2026-12-20T18:00:00Z",
    supersedes_id: null,
    game: {
      id: "game-" + id,
      away_team: "Harbor Hawks",
      home_team: "Summit Peaks",
      away_abbreviation: "HAR",
      home_abbreviation: "SUM",
      tipoff,
      tipoff_tbd: false,
      status: "STATUS_SCHEDULED",
      slug: "game-" + id,
      provider_id: "1",
      venue: null,
      season: 2027,
      season_type: 2,
      away_score: null,
      home_score: null,
      source: "",
      updated_at: createdAt,
    },
    history: made.map((rebounds, i) => ({
      game_id: `h-${id}-${i}`,
      team: "Summit Peaks",
      athlete_id: "77" + id.length,
      player,
      minutes: 24,
      points: 10,
      rebounds,
      tipoff: new Date(now - (i + 1) * 86400000).toISOString(),
    })),
  };
  return { post, pick };
}

test("Bet of the Day is today's open Dealer play with the best last-10 record", () => {
  const a = play("a", "Alex Rowan", 7.5, -114, [8, 9, 3, 10, 8, 2, 9, 8, 1, 9]); // 7 of 10
  const b = play("bb", "Blake Ostrom", 6.5, 120, [7, 8, 9, 7, 2, 8, 9, 7, 8, 1]); // 8 of 10
  const best = betOfTheDay([a.post, b.post], "dealer", [a.pick, b.pick], now);
  assert.ok(best);
  assert.equal(best.side, "Blake Ostrom Over");
  assert.equal(best.line, "6.5");
  assert.equal(best.price, 120);
  assert.equal(best.book, "FanDuel");
  assert.equal(best.matchup, "HAR @ SUM");
  assert.match(best.reasoning, /^Cleared this line in 8 of the last 10 games · [\d.]+ REB per game\.$/);
  assert.equal(best.verified, false);
  assert.match(best.caveat ?? "", /not a validated model edge/);
  assert.equal(best.researchHref, "/community?sport=nba&post=bb#post-bb");
});

test("a tie goes to the earlier tip", () => {
  const late = play("late", "Casey Lund", 7.5, -110, [8, 8, 8, 8, 8, 8, 8, 1, 1, 1], "2026-12-21T01:00:00Z");
  const early = play("early", "Drew Pace", 7.5, -110, [8, 8, 8, 8, 8, 8, 8, 1, 1, 1], "2026-12-20T23:00:00Z");
  const best = betOfTheDay([late.post, early.post], "dealer", [late.pick, early.pick], now);
  assert.equal(best?.side, "Drew Pace Over");
});

test("PASS (null) when nothing qualifies: not the Dealer, yesterday, started, stale price, no log", () => {
  const a = play("a", "Alex Rowan", 7.5, -114, [8, 9, 3, 10, 8, 2, 9, 8, 1, 9]);
  assert.equal(betOfTheDay([], "dealer", [], now), null);
  assert.equal(betOfTheDay([a.post], "someone-else", [a.pick], now), null);
  assert.equal(betOfTheDay([a.post], undefined, [a.pick], now), null);
  const yesterday = play("y", "Alex Rowan", 7.5, -114, [8, 9, 3, 10, 8, 2, 9, 8, 1, 9], tip, "2026-12-19T15:00:00Z");
  assert.equal(betOfTheDay([yesterday.post], "dealer", [yesterday.pick], now), null);
  assert.equal(betOfTheDay([a.post], "dealer", [a.pick], Date.parse("2026-12-20T18:30:00Z")), null);
  assert.equal(betOfTheDay([a.post], "dealer", [{ ...a.pick, odds: -120 }], now), null);
  assert.equal(betOfTheDay([a.post], "dealer", [{ ...a.pick, history: a.pick.history!.slice(1) }], now), null);
  assert.equal(betOfTheDay([a.post], "dealer", [], now), null);
});

test("live Zone renders a side only from qualified server line; never a synthetic preview", () => {
  const source = readFileSync("src/components/community-feed.tsx", "utf8");
  assert.doesNotMatch(source, /betOfTheDay\(/);
  assert.match(source, /researchSpotlight\(dailyUid, publisher, spotlightRead\)/);
  assert.match(source, /\{fixtureDaily \? <BetOfDayCard pick=\{fixtureDaily\.pick\} \/> : <ResearchSpotlightCard spotlight=\{spotlight\} uid=\{combinedViewer \? null : dailyUid\} \/>\}/);
  assert.match(source, /setSpotlightRead\(null\)/);
  assert.match(source, /community_dealer_feed", \{ p_sport: "all", p_limit: SPOTLIGHT_LIMIT \}/);
  const lib = readFileSync("src/lib/zone-research-spotlight.ts", "utf8");
  assert.doesNotMatch(lib, /\.rpc\(|fetch\(|insert|upsert/);
  const card = readFileSync("src/components/zone2/research-spotlight-card.tsx", "utf8");
  assert.match(card, /const readPath="\/api\/zone\/line-of-day"/);
  assert.match(card, /Authorization:"Bearer "\+token/);
  assert.match(card, /candidate=parseQualifiedLine\(body\.line\);verifiedNull=body\.line===null/);
  assert.match(card, /\{candidate\?<\>[\s\S]*className="zd-price"[\s\S]*<GamblyLink[\s\S]*showKalshi=\{false\}[\s\S]*beforeOpen=\{recheck\} allowTransfer=\{current\}[\s\S]*<\/>\s*:!uid\|\|settled===uid\?<\>[\s\S]*No line published yet today\.[\s\S]*Loading today’s line…/);
  // Mike, Dec 30: no fictional demo pick in production; a published pick fills the card instead.
  assert.doesNotMatch(card, /OwnerLineDemo|being reviewed/);
  assert.doesNotMatch(card, /Open matchup|Add leg|betOfTheDay\(|entry\.label|spotlight\?\.publication/);
  assert.match(card, /publish\(candidate,verifiedNull\)/);
});

test("a stale quote is never Bet of the Day, even while its slip leg is open", () => {
  // 8.5h before tip the lay window is 7h; a quote observed 7.5h ago is stale.
  const fresh = play("f", "Alex Rowan", 7.5, -114, [8, 9, 3, 10, 8, 2, 9, 8, 1, 9]); // 7 of 10
  const stale = play("s", "Blake Ostrom", 6.5, 120, [7, 8, 9, 7, 2, 8, 9, 7, 8, 1]); // 8 of 10
  stale.pick.quote_observed_at = new Date(now - 7.5 * 3600000).toISOString();
  const best = betOfTheDay([fresh.post, stale.post], "dealer", [fresh.pick, stale.pick], now);
  assert.equal(best?.side, "Alex Rowan Over");
  assert.equal(betOfTheDay([stale.post], "dealer", [stale.pick], now), null);
});

test("Bet of the Day fails closed: unknown publisher, superseded, started, postponed or expired picks are PASS", () => {
  const base = () => play("n", "Alex Rowan", 7.5, -114, [8, 9, 3, 10, 8, 2, 9, 8, 1, 9]);
  const ok = base();
  assert.ok(betOfTheDay([ok.post], "dealer", [ok.pick], now), "control case qualifies");
  // Unknown or wrong publisher: never a Dealer card.
  assert.equal(betOfTheDay([ok.post], undefined as unknown as string, [ok.pick], now), null);
  assert.equal(betOfTheDay([ok.post], "someone-else", [ok.pick], now), null);
  // No pool at all (e.g. no NBA Dealer posts today).
  assert.equal(betOfTheDay([], "dealer", [], now), null);
  // Withdrawn or moved: a newer pick supersedes it.
  const moved = base();
  const newer = { ...moved.pick, id: "pick-newer", line: 8.5, supersedes_id: moved.pick.id };
  assert.equal(betOfTheDay([moved.post], "dealer", [moved.pick, newer], now), null);
  // Started, postponed, or past its editorial expiry.
  for (const status of ["STATUS_IN_PROGRESS", "STATUS_POSTPONED", "STATUS_FINAL"]) {
    const g = base();
    g.pick.game = { ...g.pick.game!, status };
    assert.equal(betOfTheDay([g.post], "dealer", [g.pick], now), null, status);
  }
  const expired = base();
  expired.pick.expires_at = new Date(now - 60000).toISOString();
  assert.equal(betOfTheDay([expired.post], "dealer", [expired.pick], now), null);
  // Yesterday's post is not today's pick.
  const old = play("o", "Alex Rowan", 7.5, -114, [8, 9, 3, 10, 8, 2, 9, 8, 1, 9], tip, "2026-12-19T14:00:00Z");
  assert.equal(betOfTheDay([old.post], "dealer", [old.pick], now), null);
});

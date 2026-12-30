import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { easternMidnightAfter, marketLabel, publishedLineOfDay } from "../src/lib/zone-line-of-day-published.mjs";
import { parseQualifiedLine, canTransferQualifiedLine, lineSelectionLabel } from "../src/lib/zone-line-of-day-contract";

// Synthetic fixtures only. 9:05 AM ET publication for a 9:00 PM ET tip on Dec 30.
const now = Date.parse("2026-12-30T19:00:00Z");
const game = { id: "g1", provider_id: "401000001", away_team: "Fixture Away", home_team: "Fixture Home", tipoff: "2026-12-31T02:00:00Z", status: "STATUS_SCHEDULED" };
const pick = (over: Record<string, unknown> = {}) => ({
  id: "p1", game_id: "g1", player: "Fixture Wing", market: "player_points", direction: "Over", line: "13.5", odds: -112, book: "FanDuel",
  rationale: "Fixture Wing started every recent game. Second sentence is not shown.", published_at: "2026-12-30T14:05:00Z", supersedes_id: null,
  game, ...over,
});

test("Eastern midnight handles standard and daylight time", () => {
  assert.equal(new Date(easternMidnightAfter(Date.parse("2026-12-31T02:00:00Z"))).toISOString(), "2026-12-31T05:00:00.000Z");
  assert.equal(new Date(easternMidnightAfter(Date.parse("2026-07-04T23:00:00Z"))).toISOString(), "2026-07-05T04:00:00.000Z");
});

test("today's published pick becomes the line, held until midnight ET", () => {
  const line: any = publishedLineOfDay([pick()], now);
  assert.equal(line.kind, "published");
  assert.equal(line.matchup, "Fixture Away @ Fixture Home");
  assert.equal(line.market, "Points"); assert.equal(line.threshold, 13.5); assert.equal(line.americanPrice, -112);
  assert.equal(line.reasoning, "Fixture Wing started every recent game.");
  assert.equal(line.expiresAt, "2026-12-31T05:00:00.000Z");
  const parsed = parseQualifiedLine(line, now);
  assert.ok(parsed); assert.equal(lineSelectionLabel(parsed!), "Fixture Wing Over 13.5 Points");
  assert.equal(canTransferQualifiedLine(parsed!, now), false, "published price is not a live quote");
});

test("the line does not expire at tip-off or at the final; it ends at midnight ET", () => {
  const afterTip = Date.parse("2026-12-31T03:30:00Z");
  const live: any = publishedLineOfDay([pick({ game: { ...game, status: "STATUS_IN_PROGRESS" } })], afterTip);
  assert.equal(live.gameState, "live"); assert.ok(parseQualifiedLine(live, afterTip));
  const lateNight = Date.parse("2026-12-31T04:59:00Z");
  const final: any = publishedLineOfDay([pick({ game: { ...game, status: "STATUS_FINAL" } })], lateNight);
  assert.equal(final.gameState, "final"); assert.ok(parseQualifiedLine(final, lateNight));
  assert.equal(parseQualifiedLine(final, Date.parse("2026-12-31T05:00:01Z")), null);
  assert.equal(publishedLineOfDay([pick()], Date.parse("2026-12-31T05:00:01Z")), null, "yesterday's game is not today's line");
});

test("latest unsuperseded pick wins; superseded, other days, postponed and malformed rows are skipped", () => {
  const later = pick({ id: "p2", player: "Fixture Guard", published_at: "2026-12-30T15:00:00Z" });
  assert.equal((publishedLineOfDay([pick(), later], now) as any).id, "p2");
  const replacement = pick({ id: "p3", published_at: "2026-12-30T16:00:00Z", supersedes_id: "p2", odds: 90 });
  assert.equal((publishedLineOfDay([pick(), later, replacement], now) as any).id, "p1", "malformed replacement still retires p2");
  for (const bad of [
    { game: { ...game, tipoff: "2027-01-01T02:00:00Z" } }, { game: { ...game, status: "STATUS_POSTPONED" } },
    { published_at: "2026-12-30T20:00:00Z" }, { direction: "Push" }, { line: "abc" }, { odds: 50 }, { book: "Other" },
    { market: "team_total" }, { rationale: "" }, { game_id: "other" },
  ]) assert.equal(publishedLineOfDay([pick(bad)], now), null, JSON.stringify(bad));
});

test("market labels are readable", () => {
  assert.equal(marketLabel("player_rebounds"), "Rebounds");
  assert.equal(marketLabel("player_points_rebounds_assists"), "Pts + Reb + Ast");
  assert.equal(marketLabel("player_double_double"), "Double Double");
  assert.equal(marketLabel("spreads"), null);
});

test("route answers with the published pick only after member and age checks, without writes", () => {
  const route = readFileSync("src/app/api/zone/line-of-day/route.ts", "utf8");
  assert.match(route, /status === 200 \? publishedLineOfDay\(await published, Date\.now\(\)\) : null/);
  assert.ok(route.indexOf("requestUser(req)") < route.indexOf('from("nba_editorial_picks")\n'));
  assert.match(route, /if \(!access\.data\.allowed \|\| \(age\.data\.required && !age\.data\.verified\)\) return reply\(null, 403\)/);
  assert.doesNotMatch(route, /serviceDb|\.insert\(|\.upsert\(|\.update\(|\.delete\(|fetch\(/);
});

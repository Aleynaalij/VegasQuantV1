import assert from "node:assert/strict";
import { test } from "node:test";
import type { PublicationPost } from "../src/lib/zone-publication-card";
import { easternDay, researchPinsReadState, todaysResearchPins, todaysSheetPins } from "../src/lib/zone-sheet-pins";

function sheet(
  id: string,
  away: string,
  home: string,
  tip: string,
  created_at: string,
  extra: Partial<PublicationPost> = {},
): PublicationPost {
  return {
    id,
    title: `NBA Matchup Cheat Sheet · ${away} City @ ${home} City`,
    body: `RESEARCH ONLY · ${away} @ ${home} · Fri, Dec 18 · ${tip}\n\nMatchup and sources\nhttps://vegasquant.app/nba/games/${away.toLowerCase()}-${home.toLowerCase()}-20261218`,
    sport: "nba",
    legs: [],
    created_at,
    card: "vq-publication:v1",
    ...extra,
  };
}

const now = new Date("2026-12-18T20:00:00Z"); // 3:00 PM ET

test("eastern day rolls over at midnight ET, not UTC", () => {
  assert.equal(easternDay(new Date("2026-12-19T04:30:00Z")), "2026-12-18");
  assert.equal(easternDay(new Date("2026-12-19T05:30:00Z")), "2026-12-19");
});

test("pins today's sheets once per matchup, ordered by tip time", () => {
  const pins = todaysSheetPins(
    [
      sheet("late", "AAA", "BBB", "10:00 PM ET", "2026-12-18T14:10:00Z"),
      sheet("early", "CCC", "DDD", "7:00 PM ET", "2026-12-18T14:09:00Z"),
      sheet("old-copy", "AAA", "BBB", "10:00 PM ET", "2026-12-18T14:01:00Z"),
      sheet("noon", "EEE", "FFF", "12:30 PM ET", "2026-12-18T14:08:00Z"),
    ],
    now,
  );
  assert.deepEqual(pins, [
    { id: "noon", matchup: "EEE @ FFF", tip: "12:30 PM ET" },
    { id: "early", matchup: "CCC @ DDD", tip: "7:00 PM ET" },
    { id: "late", matchup: "AAA @ BBB", tip: "10:00 PM ET" },
  ]);
});

test("leaves out yesterday's sheets and posts that are not verified sheets", () => {
  const pins = todaysSheetPins(
    [
      sheet("yesterday", "AAA", "BBB", "7:00 PM ET", "2026-12-17T14:00:00Z"),
      sheet("member", "CCC", "DDD", "7:00 PM ET", "2026-12-18T14:00:00Z", {
        card: null,
      }),
      sheet("slip", "EEE", "FFF", "7:00 PM ET", "2026-12-18T14:00:00Z", {
        legs: ["Leg"],
      }),
      sheet("nhl", "GGG", "HHH", "7:00 PM ET", "2026-12-18T14:00:00Z", {
        sport: "nhl",
      }),
    ],
    now,
  );
  assert.deepEqual(pins, []);
});

test("falls back to the title when the research line is missing", () => {
  const p = sheet("t", "AAA", "BBB", "7:00 PM ET", "2026-12-18T14:00:00Z");
  p.body = p.body.replace(/^RESEARCH ONLY[^\n]*\n/, "");
  assert.deepEqual(todaysSheetPins([p], now), [
    { id: "t", matchup: "AAA City @ BBB City", tip: null },
  ]);
});

test("the pinned strip refreshes with the feed, so sheets posted while the Zone is open appear", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync("src/components/zone-sheet-pins.tsx", "utf8");
  assert.match(source, /window\.addEventListener\("focus", load\)/);
  assert.match(source, /setInterval\(load, 60000\)/);
  assert.match(source, /clearInterval\(timer\)/);
  // Each refresh re-runs the Eastern-day filter against the current clock.
  assert.match(source, /researchPinsReadState\(nba, nhl, sport\)/);
  assert.match(source, /if \(live && current === request\)/);
  assert.match(source, /window\.removeEventListener\("focus", load\)/);
  assert.match(source, /snapshot\?\.uid === uid && snapshot\.sport === sport/);
  const volume = sheet("new", "AAA", "BBB", "7:00 PM ET", "2026-12-18T20:30:00Z", { card: "nba-threes:2026-12-18" });
  assert.deepEqual(researchPinsReadState([volume], [], "nba", now).pins, []);
  assert.deepEqual(researchPinsReadState([volume], [], "nba", new Date("2026-12-18T21:00:00Z")).pins.map(p => p.label), ["3PT Volume"]);
  assert.deepEqual(researchPinsReadState([volume], [], "nba", new Date("2026-12-19T05:00:00Z")).pins, []);
  assert.equal(researchPinsReadState([volume], null, "all", new Date("2026-12-18T21:00:00Z")).status, "unavailable");
});

test("pins today's original NBA volume and NHL chart without mistaking the builder for a post", () => {
  const old = sheet("old", "AAA", "BBB", "7:00 PM ET", "2026-12-18T14:00:00Z", { card: "nba-threes:2026-12-17" });
  const volume = { ...old, id: "volume", card: "nba-threes:2026-12-18" };
  const staleDuplicate = { ...volume, id: "repeat", created_at: "2026-12-18T13:55:00Z" };
  const future = { ...volume, id: "future", created_at: "2026-12-18T21:00:00Z" };
  const chart = { ...volume, id: "chart", sport: "nhl", title: "NHL Charts · TOR @ BOS", card: "nhl-charts:11111111-1111-1111-1111-111111111111" };
  const matchup = sheet("game", "CCC", "DDD", "7:00 PM ET", "2026-12-18T14:00:00Z");
  assert.deepEqual(todaysResearchPins([old, staleDuplicate, volume, future, matchup], [chart], "all", now).map(p => p.href), [
    "/community?sport=nba&post=volume#post-volume",
    "/nba?tab=cheat-sheet",
    "/nhl?tab=cheat-sheet",
    "/nba/matchup-sheet/game",
    "/community?sport=nhl&post=chart#post-chart",
  ]);
  assert.deepEqual(todaysResearchPins([old], [], "nba", now), []);
  assert.deepEqual(todaysResearchPins([volume], [chart], "nba", now).map(p => p.label), ["3PT Volume"]);
  assert.deepEqual(todaysResearchPins([volume], [chart], "nhl", now).map(p => p.label), ["NHL Cheat Sheet", "TOR @ BOS"]);
  const midnight = new Date("2026-12-19T05:00:00Z");
  assert.deepEqual(todaysResearchPins([volume], [chart], "all", midnight).map(p => p.href), ["/nba?tab=cheat-sheet", "/nhl?tab=cheat-sheet"]);
});

test("Zone rail scrolls internally without enabling page-level tab swipes", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync("src/components/zone2/zone-x.css", "utf8");
  const rail = readFileSync("src/components/zone-sheet-pins.css", "utf8");
  const view = readFileSync("src/components/zone-sheet-pins.tsx", "utf8");
  assert.match(css, /grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(rail, /\.zone-sheet-pins ul \{[^}]*overflow-x: auto/);
  assert.match(view, /<ul data-no-tab-swipe>/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { weekly, weatherWindow, researchQuoteHold, near, snapshot, type Stored } from "../src/lib/nfl-slate";
import type { MatchupGame } from "../src/lib/matchups";
const now = Date.parse("2026-12-13T13:00:00Z");
const game: MatchupGame = {
  id: "a",
  slug: "sample",
  sport: "nfl",
  away_team: "Away",
  home_team: "Home",
  kickoff: "2026-12-13T18:00:00Z",
  season: 2026,
  week: 14,
  venue: "Test",
  slot: "Sunday",
  created_at: "",
};
const row: Stored = {
  game_id: "a",
  kind: "odds",
  recorded_at: new Date(now).toISOString(),
  observed_at: null,
  payload: {
    book: "FanDuel",
    market: "h2h",
    outcomes: [
      { name: "Home", price: -125 },
      { name: "Away", price: 115 },
    ],
  },
};
test("weekly selector stays NFL only, includes Thursday and respects a valid next-week link", () => {
  const early = { ...game, slug: "early", kickoff: "2026-12-11T01:00:00Z" };
  const next = {
    ...game,
    slug: "next",
    week: 15,
    kickoff: "2026-12-18T01:00:00Z",
  };
  const games: MatchupGame[] = [next, game, { ...game, sport: "nba" }, early];
  assert.deepEqual(weekly(games, now, null), [early, game]);
  assert.deepEqual(weekly(games, now, "next"), [next]);
});
test("weather window only includes selectable games from the given slate", () => {
  const other = { ...game, id: "b", kickoff: new Date(now + 36 * 3600000).toISOString() };
  const fullSlate = [
    game, other,
    { ...game, id: "past", kickoff: new Date(now).toISOString() },
    { ...game, id: "late", kickoff: new Date(now + 36 * 3600000 + 1).toISOString() },
    { ...game, id: "tbd", kickoff_tbd: true },
  ];
  assert.deepEqual(weatherWindow(fullSlate, now), [game, other]);
  assert.deepEqual(weatherWindow(fullSlate.filter(g => g.id === "b"), now), [other]);
  assert.deepEqual(weatherWindow([], now), []);
});
test("the no-vig split is team matched, pregame and never revives a withdrawn pair", () => {
  const read = snapshot(game, [row], now).h2h!;
  assert.ok(read.split.home.probability > 0.5);
  assert.equal(read.first.price, 115);
  assert.equal(snapshot(game, [row], Date.parse(game.kickoff)).h2h, undefined);
  assert.equal(snapshot(game, [{ ...row, game_id: "b" }], now).h2h, undefined);
  assert.equal(
    snapshot(
      game,
      [
        row,
        {
          ...row,
          recorded_at: new Date(now + 1).toISOString(),
          payload: { ...row.payload, outcomes: [] },
        },
      ],
      now + 1,
    ).h2h,
    undefined,
  );
});
test("mismatched spread and total points are excluded", () => {
  for (const market of ["spreads", "totals"]) {
    const outcomes = [
      { name: market === "totals" ? "Over" : "Home", point: 3, price: -110 },
      { name: market === "totals" ? "Under" : "Away", point: 4, price: -110 },
    ];
    assert.deepEqual(
      snapshot(
        game,
        [{ ...row, payload: { ...row.payload, market, outcomes } }],
        now,
      ),
      { injuries: [] },
    );
  }
});
test("injuries use the latest status on the right team and exclude old reports", () => {
  const item = {
    ...row,
    kind: "injury",
    payload: { player: "Test", status: "Out", team: "Home" },
  };
  const newer = {
    ...item,
    recorded_at: new Date(now + 1).toISOString(),
    payload: { ...item.payload, status: "Questionable" },
  };
  const reports = snapshot(
    game,
    [item, newer, { ...item, payload: { ...item.payload, team: "Other" } }],
    now + 1,
  ).injuries;
  assert.deepEqual(
    reports.map((i) => i.status),
    ["Questionable"],
  );
  assert.equal(snapshot(game, [item], now + 49 * 3600000).injuries.length, 0);
});
test("within reach excludes unknowns and reached tiers", () => {
  assert.deepEqual(
    [null, 8, 9, 10, 11].map((v) => near(v, 10)),
    [false, false, true, false, false],
  );
});
test("old FanDuel quotes expire even if recently ingested", () => {
  const old = new Date(now - 7 * 3600000).toISOString();
  assert.equal(
    snapshot(game, [{ ...row, observed_at: old }], now).h2h,
    undefined,
  );
});
test("postseason Week 1 excludes the same season's September Week 1", () => {
  const regular = { ...game, week: 1, kickoff: "2026-09-13T17:00:00Z" };
  const playoff = {
    ...game,
    week: 1,
    slug: "playoff",
    kickoff: "2027-01-16T21:30:00Z",
  };
  const monday = {
    ...playoff,
    slug: "monday",
    kickoff: "2027-01-19T01:15:00Z",
  };
  assert.deepEqual(
    weekly(
      [regular, playoff, monday],
      Date.parse("2027-01-15T16:00:00Z"),
      null,
    ),
    [playoff, monday],
  );
});

test("published research quote hold fails closed on missing, future or stale evidence", () => {
  const leg = { kind: "RESEARCH", quote: "-110", quote_observed_at: new Date(now - 8 * 3600000).toISOString() };
  assert.equal(researchQuoteHold(leg, now), null);
  assert.equal(researchQuoteHold(leg, now + 1), "Stale quote");
  for (const bad of [null, "bad", new Date(now + 1).toISOString()]) assert.equal(researchQuoteHold({...leg, quote_observed_at: bad}, now), "Unverified quote");
  assert.equal(researchQuoteHold({...leg, quote: null}, now), "Unverified quote");
  assert.equal(researchQuoteHold({...leg, kind: "OFFICIAL"}, now + 1), null);
});

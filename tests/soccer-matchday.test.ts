import test from "node:test";
import assert from "node:assert/strict";
import { bookComparison, fairOdds } from "../src/lib/soccer-desk";
import type { QuoteRow } from "../src/lib/best-price";

const now = Date.parse("2026-12-13T12:00:00Z");
const at = (min: number) => new Date(now + min * 60_000).toISOString();
const h2h = (
  book: string,
  home: number,
  draw: number,
  away: number,
  ago = 10,
  game = "g1",
): QuoteRow => ({
  game_id: game,
  observed_at: at(-ago),
  payload: {
    book,
    market: "h2h",
    outcomes: [
      { name: "home", price: home },
      { name: "draw", price: draw },
      { name: "away", price: away },
    ],
  },
});

test("book comparison: every book's newest result price, best first, for this match only", () => {
  const rows = [
    h2h("BetMGM", -180, 330, 520),
    h2h("DraftKings", -175, 320, 500),
    h2h("FanDuel", -185, 340, 510),
    // An older DraftKings snapshot never revives.
    h2h("DraftKings", -150, 300, 450, 60),
    // Another match.
    h2h("Caesars", 200, 200, 200, 10, "g2"),
  ];
  const c = bookComparison(rows, "g1", now);
  assert.deepEqual(
    c.home.map((q) => [q.book, q.price]),
    [
      ["DraftKings", -175],
      ["BetMGM", -180],
      ["FanDuel", -185],
    ],
  );
  assert.equal(c.draw[0].book, "FanDuel");
  assert.equal(c.away[0].price, 520);
});

test("book comparison: stale quotes are left out", () => {
  const c = bookComparison([h2h("BetMGM", -180, 330, 520, 13 * 60)], "g1", now);
  assert.deepEqual(c, { home: [], draw: [], away: [] });
});

test("fair odds from a chance", () => {
  assert.equal(fairOdds(0.455), 120);
  assert.equal(fairOdds(0.5), -100);
  assert.equal(fairOdds(0.75), -300);
  assert.equal(fairOdds(0), null);
  assert.equal(fairOdds(1), null);
  assert.equal(fairOdds(Number.NaN), null);
});

test("matchday: prices and the forecast stay members-only, and player cards never claim a model", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync("src/components/sport/soccer-matchday.tsx", "utf8");
  // Each priced panel checks access before it shows anything.
  for (const fn of [
    "function Forecast(",
    "function Books(",
    "function PropFinder(",
    "function Form(",
  ]) {
    const body = src.slice(
      src.indexOf(fn),
      src.indexOf("\nfunction ", src.indexOf(fn) + 1),
    );
    assert.match(body, /access/, fn);
  }
  // No soccer player model exists: cards show prices and implied chances only.
  const card = src.slice(src.indexOf("function PropCard("));
  assert.doesNotMatch(card, /edge|projection|model/i);
  // The desk only shows the redesign on the framed (production) path.
  const desk = readFileSync("src/components/sport/soccer-desk.tsx", "utf8");
  assert.match(desk, /\{picker && page \? \(/);
});

test("matchday: the prop list CSS never hides cards the finder counts as shown", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync("src/components/sport/soccer-matchday.css", "utf8");
  // PropFinder slices to SHOWN and offers "Tap to view N more"; a CSS
  // nth-child cap on top of that would hide a card with no way to reveal it.
  assert.doesNotMatch(css, /sd-props[^{]*nth-child/);
});

test("matchday: associates each goal average with its team and labels bookmaker consensus", async () => {
  const { readFile } = await import("node:fs/promises");
  const src = await readFile("src/components/sport/soccer-matchday.tsx", "utf8");
  const forecast = src.slice(src.indexOf("function Forecast("), src.indexOf("function Form("));
  assert.match(forecast, /Projected goals · model average/);
  assert.match(forecast, /game\.home\.short_name \|\| game\.home\.name\}<\/dt>[\s\S]*?model\.h\.toFixed\(2\)/);
  assert.match(forecast, /game\.away\.short_name \|\| game\.away\.name\}<\/dt>[\s\S]*?model\.a\.toFixed\(2\)/);
  assert.match(forecast, /"Sportsbook consensus"/);
  assert.doesNotMatch(forecast, /Projected score/i);
});

test("matchday: the strip follows the live board and opens on the next match to kick off", async () => {
  const { defaultMatch, featuredMatches } = await import("../src/lib/soccer-desk");
  const g = (id: string, start: number) =>
    ({
      game: {
        id,
        provider_id: `9${id}`,
        start_time: at(start),
        start_time_tbd: false,
      },
      state: start > 0 ? "upcoming" : "live",
      result: null,
      total: null,
    }) as unknown as Parameters<typeof featuredMatches>[0][number];
  const team = (score: number | null) => ({ name: "Fixture", abbreviation: "FIX", score, logo: null });
  const matches = [g("1", -100), g("2", -95), g("3", -10), g("4", 60), g("5", 120)];
  // ESPN: match 1 has finished, match 2 is in play, match 3 (still "upcoming" on the page) kicked off.
  const scores = [
    { id: "91", start: at(-100), state: "post", detail: "FT", home: team(4), away: team(1) },
    { id: "92", start: at(-95), state: "in", detail: "90'+1'", home: team(2), away: team(1) },
    { id: "93", start: at(-10), state: "in", detail: "10'", home: team(0), away: team(0) },
  ] as const;
  matches[2] = { ...matches[2], state: "upcoming" };
  const choices = featuredMatches(matches, scores as never);
  assert.deepEqual(
    choices.map((c) => [c.game.id, c.state, c.live?.detail ?? null]),
    [
      ["2", "live", "90'+1'"],
      ["3", "live", "10'"],
      ["4", "upcoming", null],
      ["5", "upcoming", null],
    ],
  );
  assert.equal(defaultMatch(choices)?.game.id, "4");
  // Without live scores the page's own state stands; with nothing upcoming, the first live match.
  assert.deepEqual(featuredMatches(matches.slice(0, 2)).map((c) => c.game.id), ["1", "2"]);
  assert.equal(defaultMatch(featuredMatches(matches.slice(0, 2)))?.game.id, "1");
});

test("matchday: a match in play shows the live score, never the kickoff outlook", async () => {
  const src = await (await import("node:fs/promises")).readFile(
    "src/components/sport/soccer-matchday.tsx",
    "utf8",
  );
  assert.match(src, /if \(m\.state === "live"\) return <InPlay m=\{m\} \/>/);
  assert.match(src, /Pre-match prices closed at kickoff/);
});

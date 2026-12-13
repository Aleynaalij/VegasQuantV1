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

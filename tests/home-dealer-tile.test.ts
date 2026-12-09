import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dealerTile } from "../src/lib/home-dealer";

test("Dealer titles split into kind, matchup and game day", () => {
  assert.deepEqual(dealerTile("WR Research · Fixture Hawks @ Fixture Owls · Thu Dec 10"), {
    kind: "WR Research",
    away: "Fixture Hawks",
    home: "Fixture Owls",
    when: "Thu Dec 10",
  });
  assert.deepEqual(dealerTile("NHL Charts · Fixture Pucks @ Fixture Sticks"), {
    kind: "NHL Charts",
    away: "Fixture Pucks",
    home: "Fixture Sticks",
    when: null,
  });
  assert.deepEqual(dealerTile("Fixture A vs. Fixture B · Dec 12"), {
    kind: "Dealer research",
    away: "Fixture A",
    home: "Fixture B",
    when: "Dec 12",
  });
});

test("titles without a matchup keep their words as the kind", () => {
  assert.deepEqual(dealerTile("NBA Threes Board · Slate notes"), {
    kind: "NBA Threes Board · Slate notes",
    away: null,
    home: null,
    when: null,
  });
  assert.equal(dealerTile("").kind, "Dealer research");
});

test("production Home draws Dealer publications as visual tiles, not text blocks", () => {
  const home3 = readFileSync("src/components/home3/home3.tsx", "utf8");
  assert.match(home3, /<HomeDealer sport="all" zoneHref=\{zoneHref\} variant="tiles" \/>/);
  const dealer = readFileSync("src/components/home2/home-dealer.tsx", "utf8");
  assert.match(dealer, /variant === "tiles"/);
  assert.match(dealer, /className="h3-dl-rail g-rail"/);
});

test("plain 'at' only counts between capitalised team names", () => {
  assert.equal(dealerTile("Fixture Hawks at Fixture Owls · Sun Dec 13").home, "Fixture Owls");
  assert.equal(dealerTile("Look at the line · Dec 13").away, null);
  assert.equal(dealerTile("Fixture A VS Fixture B").away, "Fixture A");
});

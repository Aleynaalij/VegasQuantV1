import { test } from "node:test";
import assert from "node:assert/strict";
import { researchOnDesk } from "../src/lib/desk-research-route";

test("old research links land on each desk's research with their filters", () => {
  assert.equal(
    researchOnDesk("nfl", { tab: "research", q: "Sample", sort: "line" }),
    "/nfl?scope=all&q=Sample&sort=line#nfl-research",
  );
  // NBA research sits in the Prop Finder tab.
  assert.equal(
    researchOnDesk("nba", { sport: "nba", q: "Example" }),
    "/nba?tab=props&scope=all&q=Example#nba-research",
  );
  assert.equal(
    researchOnDesk("soccer", { league: "esp.1", market: ["a", "b"] }),
    "/soccer?scope=all&league=esp.1&market=a&market=b#soccer-research",
  );
});

test("a named scope is kept and reports land on the Dealer section", () => {
  assert.equal(
    researchOnDesk("nhl", { scope: "x" }),
    "/nhl?scope=x#nhl-research",
  );
  assert.equal(
    researchOnDesk("nba", { tab: "research", view: "reports" }),
    "/nba#nba-reports",
  );
  assert.equal(
    researchOnDesk("soccer", { view: "reports", league: "eng.1" }),
    "/soccer?league=eng.1#soccer-reports",
  );
});

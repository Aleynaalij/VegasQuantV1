import test from "node:test";
import assert from "node:assert/strict";
import { tickerTag } from "@/lib/home-headlines";

test("ticker tags are the short sport names from the mockup", () => {
  assert.equal(tickerTag({ sport: "nba", label: "NBA" }), "NBA");
  assert.equal(tickerTag({ sport: "soccer", label: "Premier League" }), "SOCCER");
  assert.equal(tickerTag({ sport: "ncaab", label: "NCAAB" }), "NCAAB");
  assert.equal(tickerTag({ sport: "other", label: "UFC" }), "UFC");
  assert.equal(tickerTag({ sport: "other", label: "Boxing" }), "BOXING");
  assert.equal(tickerTag({ sport: "other", label: "Sports" }), "SPORTS");
});

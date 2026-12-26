import { test } from "node:test";
import assert from "node:assert/strict";
import { nhlFinderCoverageText } from "../src/lib/nhl-finder-coverage";
const ready = { scorer: "ready", roster: "ready" } as const;
const row = (id: string, recordedAt?: string) => ({game: {id}, recordedAt});
test("only distinct eligible games with current displayed props count", () => {
  assert.equal(nhlFinderCoverageText(["a", "b", "b"], [row("a"), row("a"), row("b", "older"), row("c")], ready), "1 of 2 upcoming games with current displayed FanDuel props.");
  assert.equal(nhlFinderCoverageText(["b"], [row("a"), row("b", "older")], ready), "0 of 1 upcoming game with current displayed FanDuel props.");
});
test("separate no slate, no coverage, failed and pending reads", () => {
  assert.equal(nhlFinderCoverageText([], [], ready), "No upcoming games in this selection.");
  assert.doesNotMatch(nhlFinderCoverageText(["a"], [], ready), /unavailable|incomplete/);
  assert.match(nhlFinderCoverageText(["a"], [], {scorer: "failed", roster: "pending"}), /Scorer prices unavailable\. Roster check pending… Coverage incomplete/);
});

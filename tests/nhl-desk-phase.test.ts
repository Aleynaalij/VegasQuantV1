import test from "node:test";
import assert from "node:assert/strict";
import { feedGame, nhlDeskPhase } from "../src/lib/nhl-desk-phase";
import type { SportGame } from "../src/lib/sport-contract";
import type { LiveGame } from "../src/lib/live-scores";

const START = "2026-12-31T19:00:00Z";
const team = (name: string, abbreviation: string) => ({ name, abbreviation, short_name: abbreviation }) as SportGame["away"];
const game = (over: Partial<SportGame> = {}): SportGame =>
  ({
    id: "g1", provider_id: "9001", start_time: START, start_time_tbd: false, status: "STATUS_IN_PROGRESS",
    completed: false, away_score: 2, home_score: 2, away: team("Sample Away Club", "SAC"), home: team("Sample Home Club", "SHC"),
    ...over,
  }) as SportGame;
const fed = (over: Partial<LiveGame> = {}): LiveGame => ({
  id: "9001", start: START, state: "in", detail: "10:34 - 2nd",
  away: { name: "Sample Away Club", abbreviation: "SAC", score: 5 },
  home: { name: "Sample Home Club", abbreviation: "SHC", score: 2 },
  ...over,
});
const start = () => "7:00 PM ET";

test("an in-progress game shows the live feed's score and clock, not the stored slate's", () => {
  assert.deepEqual(nhlDeskPhase(game(), [fed()], start), { text: "Live 5 – 2 · 10:34 - 2nd", live: true, finished: false });
});

test("without the feed, an in-progress game says Live with no possibly-old score", () => {
  for (const feed of [null, [], [fed({ id: "other", away: { name: "Else", abbreviation: "E", score: 1 }, home: { name: "Other", abbreviation: "O", score: 0 } })]])
    assert.deepEqual(nhlDeskPhase(game(), feed, start), { text: "Live", live: true, finished: false });
});

test("a final from the feed or the slate keeps its score; the feed's Final/OT is kept", () => {
  assert.deepEqual(nhlDeskPhase(game(), [fed({ state: "post", detail: "Final/OT" })], start), { text: "Final/OT 5 – 2", live: false, finished: true });
  assert.deepEqual(nhlDeskPhase(game(), [fed({ state: "post", detail: "" })], start).text, "Final 5 – 2");
  assert.deepEqual(nhlDeskPhase(game({ completed: true, status: "STATUS_FINAL", away_score: 3, home_score: 4 }), null, start), { text: "Final 3 – 4", live: false, finished: true });
});

test("upcoming games show their start; a TBD start says so; other done statuses read plainly", () => {
  assert.equal(nhlDeskPhase(game({ status: "STATUS_SCHEDULED", away_score: null, home_score: null }), null, start).text, "7:00 PM ET");
  assert.equal(nhlDeskPhase(game({ status: "STATUS_SCHEDULED", start_time_tbd: true }), null, start).text, "Time TBD");
  const postponed = nhlDeskPhase(game({ status: "STATUS_POSTPONED" }), null, start);
  assert.equal(postponed.text, "POSTPONED");
  assert.equal(postponed.live, false);
});

test("a feed copy that has not started defers to the slate; missing feed scores are left out", () => {
  assert.equal(nhlDeskPhase(game({ status: "STATUS_SCHEDULED" }), [fed({ state: "pre", detail: "7:00 PM" })], start).text, "7:00 PM ET");
  assert.equal(nhlDeskPhase(game(), [fed({ away: { name: "Sample Away Club", abbreviation: "SAC", score: null } })], start).text, "Live · 10:34 - 2nd");
});

test("the feed game is found by ESPN id, else by one team-and-start match, never by a guess", () => {
  assert.equal(feedGame(game(), [fed()])?.id, "9001");
  assert.equal(feedGame(game({ provider_id: "" }), [fed({ id: "x1" })])?.id, "x1", "same teams and start");
  assert.equal(feedGame(game({ provider_id: "" }), [fed({ id: "x1" }), fed({ id: "x2" })]), null, "two candidates: no match");
  assert.equal(feedGame(game({ provider_id: "" }), [fed({ id: "x1", start: "2027-01-02T19:00:00Z" })]), null, "a different night");
});

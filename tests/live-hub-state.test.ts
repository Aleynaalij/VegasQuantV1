import test from "node:test";
import assert from "node:assert/strict";
import {
  initialHub,
  applyHubResponse,
  liveActionsAllowed,
} from "../src/lib/live-hub-state";
import { parseGameSummary } from "../src/lib/live-game";
import { readFileSync } from "node:fs";
const now = Date.parse("2026-12-25T04:30:00Z");
const fixture = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL("./fixtures/" + name + ".json", import.meta.url),
      "utf8",
    ),
  );
const summary = (sport: "nfl" | "nba" = "nfl", final = false) => {
  const s = parseGameSummary(
    sport,
    fixture(
      sport === "nba"
        ? "espn-nba-den-tor-q3"
        : final
          ? "espn-nfl-ne-lac-final"
          : "espn-nfl-car-tb-half",
    ),
  )!;
  return {
    ...s,
    state: final ? ("post" as const) : ("in" as const),
    eventId: "401873140",
    sourceReceivedAt: new Date(now).toISOString(),
  };
};
const good = (s: ReturnType<typeof summary>) => ({ ok: true, summary: s });
test("verified final survives 503, null and stale live; new game never inherits prior data", () => {
  const key = "nfl:401873140",
    final = summary("nfl", true);
  let state = applyHubResponse(
    initialHub(key),
    key,
    "nfl",
    "401873140",
    good(final),
    now,
  );
  assert.equal(state.summary?.state, "post");
  for (const response of [
    { ok: false },
    { ok: true, summary: null },
    good(summary()),
  ]) {
    state = applyHubResponse(state, key, "nfl", "401873140", response, now);
    assert.equal(state.summary, final);
    assert.equal(state.status, "unavailable");
    assert.equal(liveActionsAllowed(state, now), false);
  }
  const wrong = applyHubResponse(
    state,
    "nfl:OTHER",
    "nfl",
    "other",
    good(final),
    now,
  );
  assert.equal(wrong.summary, null);
});
test("live data expires and actions stay blocked through null/503, then recover only with fresh exact data", () => {
  const key = "nfl:401873140",
    live = summary();
  let state = applyHubResponse(
    initialHub(key),
    key,
    "nfl",
    "401873140",
    good(live),
    now,
  );
  assert.equal(liveActionsAllowed(state, now), true);
  assert.equal(liveActionsAllowed(state, now + 46000), false);
  state = applyHubResponse(
    state,
    key,
    "nfl",
    "401873140",
    { ok: true, summary: null },
    now + 1000,
  );
  assert.equal(state.summary, live);
  assert.equal(liveActionsAllowed(state, now + 1000), false);
  state = applyHubResponse(
    state,
    key,
    "nfl",
    "401873140",
    good({ ...live, sourceReceivedAt: new Date(now - 60000).toISOString() }),
    now + 1000,
  );
  assert.equal(liveActionsAllowed(state, now + 1000), false);
  state = applyHubResponse(
    state,
    key,
    "nfl",
    "401873140",
    good({ ...live, sourceReceivedAt: new Date(now + 2000).toISOString() }),
    now + 2000,
  );
  assert.equal(liveActionsAllowed(state, now + 2000), true);
  assert.equal(
    liveActionsAllowed(
      applyHubResponse(
        state,
        key,
        "nfl",
        "401873140",
        good({ ...live, eventId: "other" }),
        now,
      ),
      now,
    ),
    false,
  );
  assert.equal(
    liveActionsAllowed(
      applyHubResponse(
        state,
        key,
        "nfl",
        "401873140",
        good(summary("nba")),
        now,
      ),
      now,
    ),
    false,
  );
});
test("NBA negative control: valid live reads still open, wrong event never carries through", () => {
  const s = summary("nba"),
    key = "nba:401873140";
  const state = applyHubResponse(
    initialHub(key),
    key,
    "nba",
    "401873140",
    good(s),
    now,
  );
  assert.equal(liveActionsAllowed(state, now), true);
  assert.equal(
    applyHubResponse(state, "nba:new", "nba", "new", good(s), now).summary,
    null,
  );
});

test("cold null and invalid or future receipts never become ready", () => {
  const key = "nfl:401873140";
  const responses = [{ok: true, summary: null}, ...(["pre", "in", "post"] as const).flatMap(state => ["", "invalid", new Date(now+1).toISOString()].map(sourceReceivedAt => ({ok: true, summary: {...summary(), state, sourceReceivedAt}})))];
  for (const response of responses) {
    const s = applyHubResponse(initialHub(key), key, "nfl", "401873140", response, now);
    assert.equal(s.status, "unavailable");
    assert.equal(s.summary, null);
    assert.equal(liveActionsAllowed(s, now), false);
  }
});

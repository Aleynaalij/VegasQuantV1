import assert from "node:assert/strict";
import { test } from "node:test";
import { deskStats, isLiveStatus } from "../src/lib/desk-stats";

const now = Date.parse("2026-12-09T23:00:00Z"); // 6pm Eastern

test("desk stats count today's games in Eastern time, live games and games still ahead", () => {
  const s = deskStats(
    [
      { start: "2026-12-09T23:30:00Z", status: "STATUS_SCHEDULED" }, // today, ahead
      { start: "2026-12-10T03:00:00Z", status: "STATUS_SCHEDULED" }, // 10pm ET: still today
      { start: "2026-12-09T22:00:00Z", status: "STATUS_IN_PROGRESS" }, // today, live
      { start: "2026-12-09T17:00:00Z", status: "STATUS_FINAL" }, // today, done
      { start: "2026-12-10T06:00:00Z", status: null }, // 1am ET tomorrow, ahead
      { start: "not a date", status: "STATUS_IN_PROGRESS" },
    ],
    now,
  );
  assert.deepEqual(s, { today: 4, live: 1, ahead: 3 });
});

test("the live feed decides live and final for the games it carries, so the hero agrees with Live now", () => {
  const games = [
    // Stored status lags: the feed says it tipped off.
    {
      start: "2026-12-09T22:30:00Z",
      status: "STATUS_SCHEDULED",
      providerId: "a",
    },
    // Stored status says live; the feed says it is over.
    {
      start: "2026-12-09T21:00:00Z",
      status: "STATUS_IN_PROGRESS",
      providerId: "b",
    },
    // A second game the feed has already finished.
    {
      start: "2026-12-09T20:00:00Z",
      status: "STATUS_SECOND_HALF",
      providerId: "e",
    },
    // Not on the feed: stored status still counts.
    {
      start: "2026-12-09T22:00:00Z",
      status: "STATUS_HALFTIME",
      providerId: "c",
    },
    // Feed says not started yet, and it starts later: still ahead.
    {
      start: "2026-12-09T23:30:00Z",
      status: "STATUS_SCHEDULED",
      providerId: "d",
    },
  ];
  const feed = [
    { id: "a", state: "in" as const },
    { id: "b", state: "post" as const },
    { id: "e", state: "post" as const },
    { id: "d", state: "pre" as const },
  ];
  assert.deepEqual(deskStats(games, now, feed), {
    today: 5,
    live: 2,
    ahead: 1,
  });
  // Without the feed, stored status alone: b, c and e are live.
  assert.deepEqual(deskStats(games, now, null), {
    today: 5,
    live: 3,
    ahead: 1,
  });
  assert.equal(deskStats(games, now, []).live, 3);
});

test("a final or postponed game is never counted live", () => {
  assert.equal(isLiveStatus("STATUS_FINAL_OVERTIME"), false);
  assert.equal(isLiveStatus("STATUS_HALFTIME"), true);
  assert.equal(isLiveStatus(null), false);
});

test("every sport desk opens as the tabbed frame under the Burgundy presentation", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (f: string) =>
    readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  for (const sport of ["nhl", "ncaab", "soccer"])
    assert.match(
      read(`src/app/${sport}/page.tsx`),
      /framed=\{burgundyPresentationEnabled\(\)\}/,
    );
  assert.match(
    read("src/components/nba-desk.tsx"),
    /<NbaHome\s+framed=\{burgundyPreview\}\s+showPropFinderPromo=\{!burgundyPreview\}\s*\/>/,
  );
  assert.match(
    read("src/components/desk.tsx"),
    /const framedHome = burgundyPreview && page === "home"/,
  );
  // Tabs keep the member watermark and the admin-only link behind their existing checks.
  assert.match(
    read("src/components/desk.tsx"),
    /access\.admin \? \(\s*<DeskLink/,
  );
});

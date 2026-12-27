import test from "node:test";
import assert from "node:assert/strict";
import { capturedAt, coverageNote, deskCoverageNote, lineCoverage, propCoverageNote } from "../src/lib/data-state";
import { soccerCapabilities } from "../src/lib/soccer-competitions";

// Fixed synthetic clock: 2026-12-13 20:00 ET.
const now = Date.parse("2026-12-14T01:00:00Z");

test("coverage and freshness are separate numbers", () => {
  const c = lineCoverage(
    {
      a: { observedAt: "2026-12-14T00:42:00Z", stale: false },
      b: { observedAt: "2026-12-13T15:00:00Z", stale: true },
      gone: { observedAt: "2026-12-14T00:50:00Z", stale: false },
    },
    ["a", "b", "c"],
  );
  // "gone" is not an open game, so it counts toward nothing.
  assert.deepEqual(c, {
    open: 3,
    covered: 2,
    current: 1,
    newest: "2026-12-14T00:42:00Z",
  });
  assert.equal(
    coverageNote(c, "FanDuel", now),
    "FanDuel lines for 2 of 3 open games: 1 current, 1 older. Newest captured 7:42 PM ET.",
  );
  assert.equal(
    coverageNote(lineCoverage({}, ["a"]), "FanDuel", now),
    "No verified current FanDuel lines in Vegas Quant for 1 open game.",
  );
  assert.equal(coverageNote(lineCoverage({}, []), "FanDuel", now), "");
});

test("a capture on another Eastern day names the day", () => {
  assert.equal(capturedAt("2026-12-14T00:42:00Z", now), "7:42 PM ET");
  assert.equal(capturedAt("2026-12-12T17:05:00Z", now), "Sat 12:05 PM ET");
  assert.equal(capturedAt("not a time", now), "time unknown");
});

test("competition desk flags variable coverage", () => {
  assert.deepEqual(soccerCapabilities("eng.1").variable, []);
  assert.ok(soccerCapabilities("eng.1").has.includes("Sportsbook prices"));
  const other = soccerCapabilities("bra.1");
  assert.ok(!other.has.includes("Sportsbook prices"));
  assert.ok(other.variable.includes("sportsbook prices"));
});

test("desk coverage: every state reads differently and nothing claims every game", () => {
  const c = lineCoverage({ a: { observedAt: "2026-12-14T00:42:00Z", stale: false } }, ["a", "b"]);
  assert.equal(deskCoverageNote("loading", c, { now }), "Checking which games have FanDuel lines…");
  assert.equal(deskCoverageNote("locked", c, { now }), "FanDuel lines are for members. The schedule stays open to everyone.");
  assert.equal(deskCoverageNote("unavailable", c, { now }), "FanDuel lines couldn’t be loaded right now, so coverage is unknown.");
  assert.equal(deskCoverageNote("ready", c, { now }), "FanDuel lines for 1 of 2 open games. Newest captured 7:42 PM ET.");
  assert.equal(
    deskCoverageNote("stale", c, { now, gapNote: "Gap." }),
    "FanDuel lines for 1 of 2 open games. Newest captured 7:42 PM ET. Gap. Couldn’t refresh; showing the last load.",
  );
  // No slate and genuine zero are different answers.
  assert.equal(deskCoverageNote("ready", lineCoverage({}, []), { now }), "No open games on this slate.");
  assert.equal(deskCoverageNote("ready", lineCoverage({}, ["a"]), { now, gapNote: "Gap." }), "No verified current FanDuel lines in Vegas Quant for 1 open game. Gap.");
  // The gap note appears only when some open games are missing a line.
  const full = lineCoverage({ a: { observedAt: "2026-12-14T00:42:00Z", stale: false } }, ["a"]);
  assert.equal(deskCoverageNote("ready", full, { now, gapNote: "Gap." }), "FanDuel lines for 1 of 1 open game. Newest captured 7:42 PM ET.");
  assert.equal(deskCoverageNote("ready", lineCoverage({}, ["a", "b"]), { now, noun: "match" }), "No verified current FanDuel lines in Vegas Quant for 2 open matches.");
});

test("prop coverage: a populated partial slate, timed per game, each market counted", () => {
  const markets: [string, string][] = [["player_points", "points"], ["player_rebounds", "rebounds"]];
  const row = (gameId: string, market: string, observedAt: string | null, stale = false) => ({ gameId, market, observedAt, stale });
  const rows = [
    row("g1", "player_points", "2026-12-14T00:40:00Z"),
    row("g1", "player_rebounds", "2026-12-14T00:42:00Z"),
    // g2: points only, and its newest quote is older than the freshness window.
    row("g2", "player_points", "2026-12-13T22:00:00Z", true),
    // g3 already tipped: not eligible, never counted even though it has rows.
    row("g3", "player_points", "2026-12-14T00:59:00Z"),
    // An unknown capture time is stale and never the newest.
    row("g4", "player_rebounds", null),
  ];
  assert.equal(
    propCoverageNote("ready", ["g1", "g2", "g4", "g5"], rows, markets, { now }),
    "FanDuel player props for 3 of 4 open games: 1 current, 2 older. Newest captured 7:42 PM ET. By market: points 2 of 4, rebounds 2 of 4.",
  );
  assert.equal(
    propCoverageNote("stale", ["g1"], rows, markets, { now }),
    "FanDuel player props for 1 of 1 open game. Newest captured 7:42 PM ET. Couldn’t refresh; showing the last load. By market: points 1 of 1, rebounds 1 of 1.",
  );
  assert.equal(propCoverageNote("ready", ["g5"], rows, markets, { now }), "No verified current FanDuel player props in Vegas Quant for 1 open game.");
  assert.equal(propCoverageNote("ready", [], rows, markets, { now }), "No open games on this slate.");
  assert.equal(propCoverageNote("locked", ["g1"], rows, markets, { now }), "FanDuel player props are for members. The schedule stays open to everyone.");
});

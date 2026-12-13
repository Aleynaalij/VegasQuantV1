import test from "node:test";
import assert from "node:assert/strict";
import { capturedAt, coverageNote, lineCoverage } from "../src/lib/data-state";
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
    "No FanDuel lines yet for 1 open game.",
  );
  assert.equal(coverageNote(lineCoverage({}, []), "FanDuel", now), "");
});

test("a capture on another Eastern day names the day", () => {
  assert.equal(capturedAt("2026-12-14T00:42:00Z", now), "7:42 PM ET");
  assert.equal(capturedAt("2026-12-12T17:05:00Z", now), "Sat 12:05 PM ET");
  assert.equal(capturedAt("not a time", now), "time unknown");
});

test("only the Premier League desk claims prices and props", () => {
  assert.deepEqual(soccerCapabilities("eng.1").lacks, []);
  assert.ok(soccerCapabilities("eng.1").has.includes("Sportsbook prices"));
  const other = soccerCapabilities("bra.1");
  assert.ok(!other.has.includes("Sportsbook prices"));
  assert.ok(other.lacks.includes("sportsbook prices"));
});

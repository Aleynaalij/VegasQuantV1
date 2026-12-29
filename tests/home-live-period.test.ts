import test from "node:test";
import assert from "node:assert/strict";
import { livePeriod, type BoardRow } from "@/lib/home3";

// Synthetic rows: the LIVE pill's period comes only from what the feed reports.
const row = (sport: BoardRow["sport"], detail: string, status = "STATUS_IN_PROGRESS", phase: BoardRow["phase"] = "live") =>
  ({ sport, phase, status, live: detail ? { detail } : null } as unknown as BoardRow);

test("live period reads the feed's short detail", () => {
  assert.equal(livePeriod(row("nba", "Q3 4:12")), "Q3");
  assert.equal(livePeriod(row("ncaab", "12:34 - 2nd Half")), "2H");
  assert.equal(livePeriod(row("ncaab", "1st 6:12")), "1H");
  assert.equal(livePeriod(row("nhl", "2nd 8:41")), "P2");
  assert.equal(livePeriod(row("nhl", "End of 2nd Period")), "P2");
  assert.equal(livePeriod(row("nfl", "4:01 - 4th")), "Q4");
  assert.equal(livePeriod(row("nba", "Halftime")), "HT");
  assert.equal(livePeriod(row("nhl", "1st Intermission")), "INT");
  assert.equal(livePeriod(row("nba", "OT 2:10")), "OT");
  assert.equal(livePeriod(row("ncaab", "2OT 1:00")), "2OT");
});

test("no period is guessed: schedule-only rows say just LIVE unless at halftime", () => {
  assert.equal(livePeriod(row("ncaab", "")), null);
  assert.equal(livePeriod(row("ncaab", "", "STATUS_HALFTIME")), "HT");
  assert.equal(livePeriod(row("nba", "Delayed")), null);
  assert.equal(livePeriod(row("nba", "Q3 4:12", "STATUS_SCHEDULED", "upcoming")), null);
});

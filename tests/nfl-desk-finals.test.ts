import test from "node:test";
import assert from "node:assert/strict";
import { reports } from "../src/lib/nfl-report-batch";
import { counter } from "../src/lib/nfl-counter";
import { acceptDeskBox, deskEvents } from "../src/lib/nfl-desk-box";
import { finalLine, pregameTotal, storedFinal } from "../src/lib/nfl-finals";
import type { Stored } from "../src/lib/nfl-slate";
const kickoff = "2026-12-19T22:00:00Z",
  start = Date.parse(kickoff);
const before = reports(start)[0];
const game = {
  id: before.baseline!.game,
  kickoff,
  away_team: "Seattle Seahawks",
  home_team: "Philadelphia Eagles",
};
const quote: Stored = {
  game_id: game.id,
  kind: "odds",
  recorded_at: "2026-12-19T21:45:09Z",
  observed_at: "2026-12-19T21:44:44Z",
  payload: {
    book: "FanDuel",
    market: "totals",
    outcomes: ["Over", "Under"].map((name) => ({
      name,
      point: 40.5,
      price: -110,
    })),
  },
};
const stored = {
  ...quote,
  kind: "score",
  recorded_at: "2026-12-20T01:00:07Z",
  payload: {
    away: { team: game.away_team, score: "25" },
    home: { team: game.home_team, score: "17" },
    status: { type: { state: "post", completed: true } },
  },
} as unknown as Stored;
test("Thursday or Saturday final survives scoreboard rotation and compares against pregame only", () => {
  const score = storedFinal(game, [stored])!;
  assert.equal(
    finalLine(score, pregameTotal(game, [quote]))?.label,
    "25–17 · Over 40.5",
  );
  assert.equal(finalLine(score, 51.5)?.grade, "Under");
  assert.equal(finalLine(score, 42)?.grade, "Push");
  assert.equal(finalLine(score)?.label, "25–17");
  assert.equal(finalLine({ ...score, state: "in" }, 40), undefined);
  assert.equal(
    storedFinal({ ...game, home_team: "other" }, [stored]),
    undefined,
  );
  for (const r of [
    { ...quote, recorded_at: kickoff },
    { ...quote, observed_at: kickoff },
    { ...quote, game_id: "wrong" },
    { ...quote, payload: { ...quote.payload, outcomes: [] } },
  ])
    assert.equal(pregameTotal(game, [r]), undefined);
});
test("Wilson's reviewed 49 yards settle exactly once across both views", () => {
  const after = reports(Date.parse("2026-12-20T13:08Z"))[0];
  assert.equal(before.value, 562);
  assert.equal(after.value, 611);
  assert.equal(after.throughWeek, 15);
  assert.equal(after.settled?.game, game.id);
  assert.equal(after.baseline, null);
  assert.deepEqual(deskEvents([after], start + 86400000), []);
});
test("Desk credit without visiting the room, corrections, and one poll per active event", () => {
  const b = before.baseline!;
  assert.deepEqual(deskEvents([before], start - 1), []);
  assert.deepEqual(deskEvents([before, before], start), [b.event]);
  const raw = {
    event: b.event,
    season: 2026,
    start,
    observed: start + 2,
    teams: ["SEA", "PHI"],
    phase: "post",
    credits: [{ player: b.athlete, team: b.team, stats: { rushingYards: 49 } }],
  };
  const box = acceptDeskBox(b.event, raw, start + 3)!;
  const read = counter(b, box, undefined, start + 3);
  assert.equal(read.current, 611);
  assert.equal(counter(b, box, read.last, start + 3).current, 611);
  assert.equal(
    acceptDeskBox(
      b.event,
      { ...raw, phase: "in", observed: start + 3 },
      start + 4,
      box,
    ),
    box,
  );
  assert.equal(acceptDeskBox("other", raw, start + 3), undefined);
  const updated = acceptDeskBox(
    b.event,
    {
      ...raw,
      observed: start + 4,
      credits: [{ ...raw.credits[0], stats: { rushingYards: 37 } }],
    },
    start + 5,
    box,
  );
  assert.equal(counter(b, updated, read.last, start + 5).current, 599);
});

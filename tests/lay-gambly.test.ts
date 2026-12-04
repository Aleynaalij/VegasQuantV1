import assert from "node:assert/strict";
import test from "node:test";
import { gamblySlipSelection } from "../src/lib/lay-gambly";
import { parseSlip, type SlipLeg } from "../src/lib/lay-slip";

const now = Date.parse("2026-12-04T23:35:00.000Z");
const sample: SlipLeg = {
  key: "private-game-key|player_points|123|19.5",
  athleteId: "private-athlete-id",
  player: "Example Player",
  side: "under",
  line: 19.5,
  stat: "PTS",
  game: "CHI @ CLE",
  over: -110,
  under: +105,
  tipoff: "2026-12-05T00:00:00.000Z",
  addedAt: "2026-12-04T22:00:00.000Z",
  observedAt: "2026-12-04T23:15:00.000Z",
};

test("Gambly copy is one selection per line with unambiguous league, matchup, market and Eastern date", () => {
  const result = gamblySlipSelection(
    [
      sample,
      {
        ...sample,
        sport: "nhl",
        expiresAt: "2026-12-04T23:55:00.000Z",
        player: "Example Skater",
        game: "NYR @ NYI",
        stat: "SOG",
        line: 2.5,
        side: "over",
      },
      {
        ...sample,
        sport: "nfl",
        expiresAt: "2026-12-04T23:55:00.000Z",
        player: "Example Receiver",
        game: "BAL @ PIT",
        stat: "Rec Yds",
        line: 44.5,
      },
    ],
    now,
  );
  assert.equal(
    result,
    [
      "NBA: Example Player under 19.5 points (CHI @ CLE, Dec 4, 2026 ET)",
      "NHL: Example Skater over 2.5 shots on goal (NYR @ NYI, Dec 4, 2026 ET)",
      "NFL: Example Receiver under 44.5 receiving yards (BAL @ PIT, Dec 4, 2026 ET)",
    ].join("\n"),
  );
  assert.doesNotMatch(result!, /private|-110|\+105|https?:/);
});

test("Gambly refuses partial slips and unsupported markets", () => {
  const closed = { ...sample, tipoff: new Date(now).toISOString() };
  const second = { ...sample, stat: "REB" };
  assert.equal(gamblySlipSelection([closed, sample], now), null);
  assert.equal(gamblySlipSelection([closed, sample, second], now), null);
  assert.equal(
    gamblySlipSelection(
      [sample, second, { ...sample, sport: "nfl", stat: "Unknown" }],
      now,
    ),
    null,
  );
});

test("NBA Gambly uses book observation after reloading and refuses an expired or unverified draft", () => {
  const tipoff = "2026-12-04T23:00:00Z";
  const first = {
    ...sample,
    tipoff,
    addedAt: "2026-12-04T16:00:00Z",
    observedAt: "2026-12-04T14:00:00Z",
  };
  const second = {
    ...sample,
    key: "game|player_rush_yds|fixture|50.5",
    stat: "RUSH YDS",
    sport: "nfl",
    tipoff,
    expiresAt: "2026-12-04T18:00:00Z",
  } as const;
  const before = Date.parse("2026-12-04T16:59:00Z");
  const after = Date.parse("2026-12-04T17:01:00Z");
  const draft = parseSlip(JSON.stringify([first, second]));
  assert.equal(draft.length, 2);
  assert.equal(draft[0].observedAt, first.observedAt);
  assert.equal(gamblySlipSelection(draft, before)?.split("\n").length, 2);
  assert.equal(gamblySlipSelection(draft, after), null);
  const legacy = parseSlip(
    JSON.stringify([{ ...first, observedAt: undefined }, second]),
  );
  assert.equal(legacy.length, 2, "legacy NBA saved draft remains readable");
  assert.equal(gamblySlipSelection(legacy, before), null);
});

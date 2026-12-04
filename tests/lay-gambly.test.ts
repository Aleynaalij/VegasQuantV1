import assert from "node:assert/strict";
import test from "node:test";
import { gamblySlipSelection } from "../src/lib/lay-gambly";
import type { SlipLeg } from "../src/lib/lay-slip";

const now = Date.parse("2026-12-04T23:35:00.000Z");
const sample: SlipLeg = {
  key: "private-game-key",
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
};

test("Gambly copy is one selection per line with unambiguous league, matchup, market and Eastern date", () => {
  const result = gamblySlipSelection(
    [
      sample,
      {
        ...sample,
        sport: "nhl",
        player: "Example Skater",
        game: "NYR @ NYI",
        stat: "SOG",
        line: 2.5,
        side: "over",
      },
      {
        ...sample,
        sport: "nfl",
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

test("Gambly excludes closed legs and does not silently export an unsupported open market", () => {
  const closed = { ...sample, tipoff: new Date(now).toISOString() };
  const second = { ...sample, stat: "REB" };
  assert.equal(gamblySlipSelection([closed, sample], now), null);
  assert.doesNotMatch(
    gamblySlipSelection(
      [{ ...closed, player: "Closed Player" }, sample, second],
      now,
    )!,
    /Closed Player/,
  );
  assert.equal(
    gamblySlipSelection(
      [sample, second, { ...sample, sport: "nfl", stat: "Unknown" }],
      now,
    ),
    null,
  );
});

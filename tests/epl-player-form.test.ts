import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appearances } from "../supabase/functions/soccer-paper/appearances";
import { playerForm, type GameLog } from "../src/lib/epl-player-form";
const event = "123456";
function fixture() {
  const sides = ["home", "away"].map((homeAway, i) => ({
    homeAway,
    team: { id: String(i + 1), displayName: homeAway },
    score: "0",
  }));
  return {
    header: {
      league: { slug: "eng.1" },
      competitions: [
        {
          id: event,
          date: "2026-12-05T14:00Z",
          status: { type: { completed: true, name: "STATUS_FULL_TIME" } },
          competitors: sides,
        },
      ],
    },
    rosters: sides.map((t, j) => ({
      ...t,
      roster: Array.from({ length: 13 }, (_, i) => ({
        athlete: { id: String(100 * j + i) },
        starter: i < 11,
        subbedIn: i === 11,
        subbedOut: i === 0,
        plays: [0, 11].includes(i)
          ? [{ substitution: true, clock: { displayValue: "75'" } }]
          : [],
        stats: Object.entries({
          appearances: i < 12 ? 1 : 0,
          redCards: 0,
          ownGoals: 0,
          totalGoals: 0,
          goalAssists: 0,
          shotsOnTarget: 0,
        }).map(([name, value]) => ({ name, value })),
      })),
    })),
  };
}
test("Scoreless final counts starts and subs, not unused players", () => {
  const sample = fixture();
  const p = appearances(sample, event)!.players;
  assert.equal(p.length, 24);
  assert.equal(p[0].minutes, 75);
  assert.equal(p[11].minutes, 15);
  assert.equal(p[1].minutes, 90);
  assert.equal(p[1].goals, 0);
  assert.ok(!p.find((x) => x.id === "12"));
  sample.rosters[0].roster[0].plays = [];
  assert.equal(appearances(sample, event)!.players[0].minutes, null);
  sample.rosters[0].roster[1].stats.find((s) => s.name === "redCards")!.value =
    1;
  assert.equal(appearances(sample, event)!.players[1].minutes, null);
});
test("Reject stale identity, unfinished games, duplicate IDs, incomplete scoring and substitute gaps", () => {
  const sample = fixture();
  assert.equal(appearances(sample, "999999"), null);
  sample.header.competitions[0].status.type.completed = false;
  assert.equal(appearances(sample, event), null);
  const other = fixture();
  other.rosters[1].roster[0].athlete.id = "0";
  assert.equal(appearances(other, event), null);
  const missing = fixture();
  missing.rosters[1].roster.splice(11, 1);
  assert.equal(appearances(missing, event), null);
  const own = fixture();
  own.header.competitions[0].competitors[0].score = "1";
  assert.equal(appearances(own, event), null);
  own.rosters[1].roster[0].stats.find((s) => s.name === "ownGoals")!.value = 1;
  assert.equal(
    appearances(own, event)!.players.reduce((n, p) => n + p.goals!, 0),
    0,
  );
});
const ko = Date.parse("2026-12-12T14:00Z");
function log(): GameLog[] {
  return Array.from({ length: 21 }, (_, i) => ({
    event: String(400000 + i),
    club: "1",
    date: new Date(ko - (i + 1) * 86400000).toISOString(),
    opponent: "B",
    players: Array.from({ length: 12 }, (_, j) => ({
      club: "1",
      id: String(j),
      start: j < 11,
      goals: i === 0 ? 1 : 0,
      assists: i === 1 ? 1 : 0,
      shots: i % 3,
      minutes: 75,
      estimated: true,
    })),
  }));
}
test("Exact line, DNP, G+A, incomplete windows, projection guard", () => {
  const l = log();
  assert.deepEqual(
    playerForm(l, "1", "1", "shots", 1.5, ko, false)!.windows.map(
      (x) => x.hits,
    ),
    [1, 3, 6],
  );
  assert.equal(
    playerForm(l, "1", "1", "shots", 0.5, ko, false)!.windows[0].hits,
    3,
  );
  assert.equal(
    playerForm(l, "1", "1", "combined", null, ko, false)!.windows[0].hits,
    2,
  );
  assert.equal(
    playerForm(l, "1", "1", "goals", null, ko, false)!.projection,
    null,
  );
  assert.equal(
    playerForm(l, "1", "1", "goals", null, ko, true)!.projection,
    10 / 55,
  );
  assert.equal(
    playerForm(l, "1", "11", "goals", null, ko, true)!.projection,
    null,
  );
  l[0].players!.splice(1, 1);
  assert.equal(
    playerForm(l, "1", "1", "goals", null, ko, true)!.windows[0].hits,
    0,
  );
  l[3].players![1].assists = null;
  assert.deepEqual(
    playerForm(l, "1", "1", "assists", 0.5, ko, true)!.windows,
    [],
  );
  l[6].players = null;
  assert.deepEqual(
    playerForm(l, "1", "1", "shots", 1.5, ko, true)!.windows.map((x) => x.n),
    [5],
  );
  l[0].date = new Date(ko).toISOString();
  assert.equal(playerForm(l, "1", "1", "shots", 1.5, ko, true), null);
});
test("SQL gates and idempotent saves", () =>
  void execFileSync(process.execPath, ["tests/sql/epl-player-form.mjs"]));

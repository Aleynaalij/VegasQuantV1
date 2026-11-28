import test from "node:test";
import assert from "node:assert/strict";
import {
  availabilityAdjust,
  availabilityNote,
  outTonight,
  tonightAvailability,
} from "../src/lib/nba-availability";
import { seasonLines, type BoxRow } from "../src/lib/nba-research-tab";

const TEAM = "Philadelphia 76ers";
// Ten team games, newest first (g10 … g1); each player plays the listed games at a fixed workload.
const rows = (
  id: string,
  player: string,
  position: string,
  minutes: number,
  played: (n: number) => boolean = () => true,
): BoxRow[] =>
  Array.from({ length: 10 }, (_, i) => 10 - i)
    .filter(played)
    .map((n) => ({
      athlete_id: id,
      player,
      team: TEAM,
      played: true,
      minutes,
      points: Math.round(minutes / 2),
      rebounds: 4,
      assists: 2,
      position,
      game_id: `g${n}`,
      tipoff: new Date(Date.UTC(2026, 10, n)).toISOString(),
    }));
const roster = [
  ...rows("1", "Joel Embiid", "C", 34),
  ...rows("2", "Tyrese Maxey", "G", 36),
  ...rows("3", "Paul George", "F", 32),
  ...rows("4", "Kelly Oubre Jr.", "F", 30),
  ...rows("5", "Quentin Grimes", "G", 28),
  ...rows("6", "Jared McCain", "G", 18),
  ...rows("7", "Andre Drummond", "C", 16),
  ...rows("8", "Kyle Lowry", "G", 14),
  // Out since game 4: his absence is already in everyone's last five.
  ...rows("9", "Long Absent", "F", 30, (n) => n <= 4),
  ...rows("10", "Deep Bench", "G", 9),
];
const lines = seasonLines(roster);
const line = (name: string) => lines.find((l) => l.player === name)!;
const key = (...names: string[]) =>
  new Set(names.map((n) => n.toLowerCase().replace(/[^a-z ]/g, "").replace(/\b(jr|sr)\b/g, "").replace(/\s+/g, " ").trim()));

test("nobody relevant out: minutes stay at the baseline", () => {
  const a = availabilityAdjust(line("Jared McCain"), lines, new Set(), 18)!;
  assert.deepEqual(a, { base: 18, minutes: 18, out: [] });
  assert.equal(availabilityNote(a), null);
});

test("Mike's case: Embiid and Maxey out, the bench guard picks up real minutes", () => {
  const a = availabilityAdjust(line("Jared McCain"), lines, key("Joel Embiid", "Tyrese Maxey"), 18)!;
  assert.deepEqual(a.out, ["Tyrese Maxey", "Joel Embiid"]);
  assert.ok(a.minutes >= 24, `expected a large gain, got ${a.minutes}`);
  assert.ok(a.minutes <= 38);
  assert.match(availabilityNote(a)!, /^\+\d+(\.\d)? min · Maxey, Embiid out$/);
  // Double weight at the absent player's position: a guard gains more from Maxey than a center.
  const guard = availabilityAdjust(line("Jared McCain"), lines, key("Tyrese Maxey"), 18)!;
  const center = availabilityAdjust(line("Andre Drummond"), lines, key("Tyrese Maxey"), 16)!;
  assert.ok(guard.minutes - 18 > center.minutes - 16);
});

test("no change for absences already in the baseline, bench absences, or a full 240", () => {
  // Out for his last five games: already priced in.
  assert.equal(availabilityAdjust(line("Jared McCain"), lines, key("Long Absent"), 18)!.minutes, 18);
  // Under 24 projected minutes: not a rotation absence.
  assert.equal(availabilityAdjust(line("Jared McCain"), lines, key("Kyle Lowry"), 18)!.minutes, 18);
  // A starter never drops, and never goes past the 38-minute cap.
  const star = availabilityAdjust(line("Paul George"), lines, key("Joel Embiid", "Tyrese Maxey"), 37)!;
  assert.ok(star.minutes >= 37 && star.minutes <= 38);
  // The remaining rotation already fills 240 minutes: nothing to hand out.
  const deep = seasonLines([
    ...roster,
    ...rows("11", "Extra One", "G", 30),
    ...rows("12", "Extra Two", "F", 30),
    ...rows("13", "Extra Three", "C", 30),
  ]);
  const full = availabilityAdjust(
    deep.find((l) => l.player === "Jared McCain")!,
    deep,
    key("Joel Embiid"),
    18,
  )!;
  assert.equal(full.minutes, 18);
});

test("only Out and Doubtful count, only for his team", () => {
  const out = outTonight(
    [
      { player: "Joel Embiid", team: TEAM, status: "Out", injury: "Knee" },
      { player: "Tyrese Maxey", team: TEAM, status: "Doubtful", injury: "" },
      { player: "Paul George", team: TEAM, status: "Questionable", injury: "" },
      { player: "Paolo Banchero", team: "Orlando Magic", status: "Out", injury: "" },
    ],
    TEAM,
  );
  assert.deepEqual([...out].sort(), ["joel embiid", "tyrese maxey"]);
  const a = tonightAvailability(
    line("Jared McCain"),
    lines,
    [{ player: "Joel Embiid", team: TEAM, status: "Out", injury: "Knee" }],
    new Date(Date.UTC(2026, 10, 12)).toISOString(),
  )!;
  assert.deepEqual(a.out, ["Joel Embiid"]);
  assert.ok(a.minutes > a.base);
});

test("Codex #334: a teammate who is not in his recent games takes no minutes from the pool", () => {
  // Traded away after game 5: his last game is still this team's, but he is in none of the last five.
  // With him counted, the remaining rotation fills 240 and nobody gains; without him, they do.
  const extra = seasonLines([
    ...roster,
    ...rows("11", "Traded Away", "G", 34, (n) => n <= 5),
    ...rows("12", "Extra Two", "F", 30),
  ]);
  const a = availabilityAdjust(
    extra.find((l) => l.player === "Jared McCain")!,
    extra,
    key("Joel Embiid"),
    18,
  )!;
  assert.ok(a.minutes > 18, `expected a gain once the traded player is ignored, got ${a.minutes}`);
});

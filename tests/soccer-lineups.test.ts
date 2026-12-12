import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lineupWindow, parseLineups, rows } from "../src/lib/soccer-lineups";

// Synthetic ESPN-shaped summary: two clubs, 4-2-3-1, eleven starters each plus two on the bench.
const side = (homeAway: string, abbr: string, xi = 11) => ({
  homeAway,
  formation: "4-2-3-1",
  team: { abbreviation: abbr },
  roster: [
    ...Array.from({ length: xi }, (_, i) => ({
      starter: true,
      jersey: String(i + 1),
      formationPlace: String(11 - i), // out of order on purpose
      position: {
        abbreviation: [
          "F",
          "AM-R",
          "AM",
          "AM-L",
          "RM",
          "LM",
          "CD-R",
          "CD-L",
          "RB",
          "LB",
          "G",
        ][i],
      },
      athlete: { displayName: `${abbr} Player ${11 - i}` },
    })),
    { starter: false, jersey: "40", athlete: { displayName: `${abbr} Sub A` } },
    { starter: false, jersey: "x9", athlete: { displayName: `${abbr} Sub B` } },
  ],
});
const at = "2026-12-12T14:00:00.000Z";

test("lineups: confirmed only when both clubs list eleven starters; home first; XI by slot", () => {
  const got = parseLineups(
    { rosters: [side("away", "AAA"), side("home", "HHH")] },
    at,
  );
  assert.equal(got.state, "confirmed");
  if (got.state !== "confirmed") return;
  assert.deepEqual(
    got.teams.map((t) => t.abbr),
    ["HHH", "AAA"],
  );
  const h = got.teams[0];
  assert.equal(h.formation, "4-2-3-1");
  assert.equal(h.starters[0].name, "HHH Player 1");
  assert.equal(h.starters[0].pos, "G");
  assert.deepEqual(
    h.bench.map((p) => [p.name, p.number]),
    [
      ["HHH Sub A", "40"],
      ["HHH Sub B", null],
    ],
  );
  // ESPN slot numbers are not row order: rows come from positions, left to right.
  assert.deepEqual(
    rows(h).map((r) => r.map((p) => p.pos)),
    [
      ["G"],
      ["LB", "CD-L", "CD-R", "RB"],
      ["LM", "RM"],
      ["AM-L", "AM", "AM-R"],
      ["F"],
    ],
  );
});

test("lineups: empty or partial rosters stay pending (no guessed XI)", () => {
  assert.equal(parseLineups({ rosters: [] }, at).state, "pending");
  assert.equal(parseLineups({}, at).state, "pending");
  assert.equal(
    parseLineups(
      { rosters: [side("home", "HHH"), side("away", "AAA", 10)] },
      at,
    ).state,
    "pending",
  );
  assert.equal(
    parseLineups({ rosters: [side("home", "HHH"), side("home", "AAA")] }, at)
      .state,
    "pending",
  );
});

test("lineups: asked for from two hours before kickoff to three after", () => {
  const ko = "2026-12-12T15:00:00Z",
    t = Date.parse(ko);
  assert.equal(lineupWindow(ko, t - 2 * 3600_000 - 1), false);
  assert.equal(lineupWindow(ko, t - 60 * 60_000), true);
  assert.equal(lineupWindow(ko, t + 3 * 3600_000 + 1), false);
  assert.equal(lineupWindow("nope", t), false);
});

test("lineups route: numeric ESPN event only, cached a minute, ESPN summary source", () => {
  const src = readFileSync("src/app/api/soccer/lineups/route.ts", "utf8");
  assert.match(src, /\/\^\\d\{6,12\}\$\/\.test\(event\)/);
  assert.match(
    src,
    /site\.api\.espn\.com\/apis\/site\/v2\/sports\/soccer\/eng\.1\/summary\?event=/,
  );
  assert.match(src, /s-maxage=60/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { scorerCards, scoredLine } from "../src/lib/nhl-scorer-cards";
import { scorerReads, type ScorerRow } from "../src/lib/nhl-scorers";
import { faceFor } from "../src/lib/zone-faces";

const T0 = Date.parse("2026-12-12T20:00:00Z"); // 3 pm ET
const iso = (t: number) => new Date(t).toISOString();
const row = (over: Partial<ScorerRow> = {}): ScorerRow => ({
  game_id: "g1",
  start_time: iso(T0 + 4 * 3600000),
  away: "BOS",
  home: "TOR",
  player: "Skater One",
  odds: 150,
  observed_at: iso(T0 - 5 * 60000),
  expires_at: iso(T0 + 25 * 60000),
  in_latest_snapshot: true,
  athlete_id: null,
  team_abbr: "TOR",
  gp: 20,
  scored: 8,
  goals: 10,
  l10_gp: 10,
  l10_scored: 4,
  toi: 18.2,
  ...over,
});

test("current prices first, shortest price first, withdrawn and started games never shown", () => {
  const rows = scorerReads([
    row({ player: "Long Shot", odds: 400 }),
    row({ player: "Favourite", odds: 110 }),
    row({ player: "Withdrawn", odds: 105, in_latest_snapshot: false }),
    row({ player: "Old Pull", odds: 100, observed_at: iso(T0 - 2 * 3600000) }),
    row({ player: "Started", game_id: "g2", odds: 90, start_time: iso(T0 - 60000) }),
  ]);
  const cards = scorerCards(rows, T0, false);
  assert.deepEqual(
    cards.map((c) => [c.read.player, c.currentUntil !== null]),
    [
      ["Favourite", true],
      ["Long Shot", true],
      ["Old Pull", false],
    ],
  );
  // A current card says until when: the earliest of expiry, 30 minutes after it was seen, puck drop.
  assert.equal(cards[0].currentUntil, T0 + 25 * 60000);
});

test("a failed refresh or no read shows no card at all", () => {
  const rows = scorerReads([row()]);
  assert.deepEqual(scorerCards(rows, T0, true), []);
  assert.deepEqual(scorerCards(null, T0, false), []);
});

test("one card per skater per game and the limit holds", () => {
  const rows = scorerReads(
    Array.from({ length: 20 }, (_, i) => row({ player: `P${i}`, odds: 120 + i })),
  );
  assert.equal(scorerCards(rows, T0, false).length, 12);
  assert.equal(scorerCards(rows, T0, false, 5).length, 5);
});

test("scored line reads from his recorded games, none when unrecorded", () => {
  const [r, none] = scorerReads([row(), row({ gp: null, scored: null })]);
  assert.equal(scoredLine(r), "Scored in 8 of 20");
  assert.equal(scoredLine(none), null);
});

test("NHL faces match by name, and a different team tonight gives no face rather than a wrong one", () => {
  const src = faceFor("nhl", "Connor McDavid");
  assert.match(src || "", /^https:\/\/assets\.nhle\.com\/mugs\/nhl\/\d{8}\/EDM\/\d+\.png$/);
  assert.equal(faceFor("nhl", "Connor McDavid", "EDM"), src);
  assert.equal(faceFor("nhl", "Connor McDavid", "TOR"), null);
  assert.equal(faceFor("nhl", "Tim Stützle", null) !== null, true, "accents normalised");
  assert.equal(faceFor("nhl", "J.J. Moser") !== null, true, "initials normalised");
  assert.equal(faceFor("nhl", "Not A Player"), null);
});

test("Home's NHL rail stays inside Frank's NHL hold and is members only", () => {
  const home = readFileSync("src/components/home3/home3.tsx", "utf8");
  assert.match(home, /<NhlChipHold>\s*<NhlScorerSection \/>\s*<\/NhlChipHold>/);
  assert.match(home, /if \(!member \|\| !scorerCards\(rows, now, failed\)\.length\) return null;/);
  const hook = readFileSync("src/lib/use-nhl-scorer-board.ts", "utf8");
  assert.match(hook, /if \(!member\) return;/, "no board read for non-members");
});

test("the desk's scorer tab shows the rail from the same board read", () => {
  const desk = readFileSync("src/components/sport/nhl-scorers.tsx", "utf8");
  assert.match(desk, /<NhlPlayerRail rows=\{rows\} now=\{now\} failed=\{failed\} \/>/);
  const rail = readFileSync("src/components/sport/nhl-player-rail.tsx", "utf8");
  assert.match(rail, /recorded \$\{clock\(r\.observed_at\)\} ET, not current/);
});

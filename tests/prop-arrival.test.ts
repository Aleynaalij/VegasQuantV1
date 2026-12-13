import test from "node:test";
import assert from "node:assert/strict";
import { arrivalRow } from "../src/lib/prop-arrival";
import type { PropRow } from "../src/lib/nba-props";

// Synthetic rows: only the fields the match reads.
const row = (player: string, game: string, market: string) =>
  ({
    key: `${player}|${game}|${market}`,
    game: { id: game },
    trend: { player, market },
  }) as unknown as PropRow;

const rows = [
  row("Fixture Guard", "g1", "player_points"),
  row("Fixture Guard", "g1", "player_rebounds"),
  row("Fixture Wing", "g2", "player_points"),
];

test("a Home link pins the exact player, game and stat", () => {
  const r = arrivalRow(rows, { q: "Fixture Guard", game: "g1", stat: "reb" });
  assert.equal(r?.key, "Fixture Guard|g1|player_rebounds");
  assert.equal(
    arrivalRow(rows, { q: "fixture wing ", game: null, stat: null })?.key,
    "Fixture Wing|g2|player_points",
  );
});

test("no note unless exactly one row matches", () => {
  // Two markets for the same player without a stat: ambiguous.
  assert.equal(
    arrivalRow(rows, { q: "Fixture Guard", game: "g1", stat: null }),
    null,
  );
  // A partial search is a search, not a picked line.
  assert.equal(
    arrivalRow(rows, { q: "Fixture", game: null, stat: null }),
    null,
  );
  assert.equal(
    arrivalRow(rows, { q: "Fixture Wing", game: "g1", stat: null }),
    null,
  );
  assert.equal(arrivalRow(rows, { q: null, game: "g1", stat: "pts" }), null);
});

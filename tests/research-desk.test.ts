import test from "node:test";
import assert from "node:assert/strict";
import {
  deskQuery,
  displayed,
  summary,
  windowSize,
  type Row,
} from "../src/lib/research-desk";

test("shared filters survive incremental edits, sorts and clear operations", () => {
  const p = deskQuery(
    "sport=nba&league=eng.1&market=SOT&split=l5&team=ABC&sort=line",
    "soccer",
    { q: "player & club", order: "desc" },
  );
  const restored = new URLSearchParams(p.toString());
  assert.equal(restored.get("q"), "player & club");
  assert.equal(restored.get("sport"), "soccer");
  assert.equal(windowSize(restored), 5);
  const row: Row = {
    key: "A",
    player: "Player & Club",
    teams: ["ABC"],
    game: "A at B",
    time: "2026-01-01",
    stat: "SOT",
    market: "Shots on target",
    line: 1.5,
    over: null,
    under: null,
    book: "Test",
  };
  const rows = [
    row,
    { ...row, line: 2.5 },
    { ...row, teams: ["DEF"] },
    { ...row, stat: "GOAL" },
  ];
  assert.deepEqual(
    displayed(rows, restored).map((r) => r.line),
    [2.5, 1.5],
  );
  const next = deskQuery(restored.toString(), "soccer", { q: "" });
  assert.equal(next.has("q"), false);
  assert.equal(next.get("league"), "eng.1");
});
test("sample statistics count only strict overs and never coerce missing games", () => {
  const games = [0, 2, 3, 5].map((value) => ({ value, date: "" }));
  assert.deepEqual(summary(games, 2), {
    n: 4,
    hits: 2,
    mean: 2.5,
    median: 2.5,
    deviation: Math.sqrt(3.25),
  });
  assert.equal(summary([], 1), null);
  assert.equal(summary([{ date: "", value: NaN }], 1), null);
});

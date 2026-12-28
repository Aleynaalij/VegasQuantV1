import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { emblemFor, emblemKey } from "../src/components/team-badge";

test("emblem keys are canonical per sport and identifier, and unknown teams get none", () => {
  assert.equal(emblemKey("Boston Celtics", "BOS", "nba"), "nba:BOS");
  assert.equal(emblemKey("Boston", " bos ", "NBA"), "nba:BOS");
  assert.notEqual(emblemKey("Boston", "BOS", "nba"), emblemKey("Boston", "BOS", "nhl"));
  assert.equal(emblemKey("Western Illinois", null, "ncaab"), "ncaab:WESTERNILLINOIS");
  for (const unknown of ["", "TBD", "tba", "Unknown", "To Be Determined"]) assert.equal(emblemKey(unknown, null, "nfl"), null);
  // A placeholder abbreviation is unknown too, whatever the name says.
  assert.equal(emblemKey("To Be Determined", "TBD", "nfl"), null);
  assert.equal(emblemKey("TBD", "UNK", "nhl"), null);
  // A real name with a placeholder abbreviation falls back to the name.
  assert.equal(emblemKey("Boston", "TBD", "nba"), "nba:BOSTON");
});

test("a stable provider ID keeps one emblem however the team is spelled", () => {
  const spellings = [["Boston Celtics", "BOS"], ["Boston Celtics", null], ["Celtics", "BOS"]] as const;
  const keys = new Set(spellings.map(([n, a]) => emblemKey(n, a, "nba", 1610612738)));
  assert.deepEqual([...keys], ["nba:id:1610612738"]);
  // Same ID number in another league is another team.
  assert.notEqual(emblemKey("Boston", "BOS", "nhl", 1610612738), emblemKey("Boston", "BOS", "nba", 1610612738));
  // Without an ID, name-only and abbreviation keys differ: callers with an ID should pass it.
  assert.notEqual(emblemKey("Boston Celtics", null, "nba"), emblemKey("Boston Celtics", "BOS", "nba"));
  // A placeholder ID is ignored.
  assert.equal(emblemKey("Boston Celtics", "BOS", "nba", "UNK"), "nba:BOS");
});

test("the same team always gets the same emblem; different teams spread across the set", () => {
  assert.deepEqual(emblemFor("nba:BOS"), emblemFor("nba:BOS"));
  const keys = ["KC", "BUF", "PHI", "DAL", "GB", "BAL", "CLE", "ATL", "SF", "DET", "MIA", "NYJ"].map((a) => `nfl:${a}`);
  const looks = new Set(keys.map((k) => { const e = emblemFor(k); return `${e.palette[0]}|${e.shape}|${e.motif}`; }));
  assert.equal(looks.size, keys.length, "no two of these teams look the same");
});

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
test("every palette keeps the identifier readable (4.5:1 or better)", () => {
  const src = readFileSync("src/components/team-badge.tsx", "utf8");
  const rows = [...src.matchAll(/\["(#[0-9A-F]{6})", "#[0-9A-F]{6}", "(#[0-9A-F]{6})"\]/gi)];
  assert.ok(rows.length >= 20);
  for (const [, field, ink] of rows) {
    const [a, b] = [lum(field), lum(ink)].sort((x, y) => y - x);
    assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${field} on ${ink}`);
  }
});

test("emblems are drawn locally: no image fetch, no league or club marks", () => {
  const src = readFileSync("src/components/team-badge.tsx", "utf8");
  assert.doesNotMatch(src, /<img|https?:\/\/|fetch\(|espncdn|logo/i);
});


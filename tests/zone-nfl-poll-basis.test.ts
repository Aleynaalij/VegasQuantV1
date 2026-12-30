import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// NFL This or That names come from season history; the card must not present them as today's
// starters (Elo, #602). The component imports CSS, so this checks its source like zone2.test.ts.
const source = readFileSync("src/components/zone2/zone-daily.tsx", "utf8");
const css = readFileSync("src/components/zone2/zone-daily.css", "utf8");

test("NFL poll says the names are season leaders, not confirmed starters, and that a no-show voids", () => {
  assert.match(
    source,
    /\{state\.sport === "nfl" && !state\.result && state\.status !== "canceled" && \(\s*<p className="zd-meta zd-tot-basis">\s*Each team&rsquo;s season leader so far, not a confirmed starter\. If either doesn&rsquo;t play, the poll is void\.\s*<\/p>/,
  );
  assert.match(css, /\.zd-tot-basis \{/);
});
test("option detail stays the team code the emblem uses", () => {
  assert.match(source, /<TeamBadge name=\{o\.detail\} abbr=\{o\.detail\}/);
});

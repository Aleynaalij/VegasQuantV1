import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MatchupScoreboard } from "../src/components/game-hub/matchup-scoreboard";
import type { LiveSummary } from "../src/lib/live-game";

const source = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const summary: LiveSummary = {
  sport: "nba", state: "in", detail: "Q3 · 8:42", period: 3, clock: "8:42", halftime: false,
  away: { name: "", abbreviation: "SA", score: 62, periods: [] },
  home: { name: "Memphis", abbreviation: "MEM", score: 58, periods: [] },
  remaining: null, teamStats: [], box: [], players: [],
  plays: [
    { period: 3, clock: "8:42", text: "Memphis makes a corner three.", team: null, scoring: true },
    { period: 3, clock: "8:50", text: "Older play.", team: null, scoring: false },
  ],
};
function render(s: LiveSummary, delayed = false) {
  return renderToStaticMarkup(createElement(MatchupScoreboard, {
    summary: s, delayed, fallbackNames: { away: "San Antonio", home: "Memphis" },
  }));
}

test("Burgundy scoreboard presents clock, actual teams and score before latest available play", () => {
  const html = render(summary);
  assert.match(html, /Q3 · 8:42/);
  assert.match(html, /SA<\/strong>.*>62<\/span>/);
  assert.match(html, /Memphis<\/strong>.*>58<\/span>/);
  assert.ok(html.indexOf("gh-room-scoreboard-teams") < html.indexOf("Latest play"));
  assert.match(html, /Latest play · 8:42/);
  assert.doesNotMatch(html, /Older play/);
});

test("delayed, pregame, missing-play and final scoreboard states never invent a data point", () => {
  assert.equal(render({ ...summary, state: "pre" }), "");
  const delayed = render({ ...summary, away: { ...summary.away, score: null }, plays: [] }, true);
  assert.match(delayed, /data-state="delayed"/);
  assert.match(delayed, /Feed delayed/);
  assert.match(delayed, /Showing the last available update/);
  assert.match(delayed, /aria-label="Score unavailable"/);
  assert.match(delayed, /Play-by-play is not available yet/);
  const final = render({ ...summary, state: "post", detail: "Final" });
  assert.match(final, />Final</);
  assert.match(final, /Last recorded play/);
  assert.doesNotMatch(final, /Latest play/);
});

test("both design fixtures require the local Burgundy guard and explicit fixture switch", () => {
  for (const name of ["game-room", "zone"]) {
    const file = source(`app/design-preview/${name}/page.tsx`);
    assert.match(file, /!localBurgundyPreviewEnabled\(\) \|\| process\.env\.VQ_DESIGN_FIXTURES !== "1"\) notFound\(\)/);
    assert.match(file, /index: false, follow: false/);
  }
  for (const name of [
    "components/game-hub/game-room-design-fixture.tsx",
    "components/zone2/zone-design-fixture.tsx",
  ]) {
    assert.doesNotMatch(source(name), /\b(fetch|supabase)\b/);
  }
});

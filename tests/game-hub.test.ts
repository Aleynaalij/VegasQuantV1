import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gameHubPath } from "../src/lib/game-hub-path";
import { gamePicksPath } from "../src/lib/game-picks";

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("one address per game: sport + slug + optional tab, malformed input falls back", () => {
  assert.equal(gameHubPath("nba", "den-tor-401910057"), "/nba/games/den-tor-401910057");
  assert.equal(gameHubPath("nfl", "car-tb-2026-12-1", "reads"), "/matchups/car-tb-2026-12-1#game-reads");
  assert.equal(gameHubPath("nhl", "a-b-1", "x;alert(1)"), "/nhl/games/a-b-1");
  assert.equal(gameHubPath("ncaab", "../etc"), "/ncaab/games");
  assert.equal(gamePicksPath("ne-chi-2026-2-7"), "/matchups/ne-chi-2026-2-7#game-picks");
  // The Prop Finder links NBA games by id; /game/nba/<id> resolves the slug.
  assert.equal(
    gameHubPath("nba", "145F67F1-A4A1-4164-B38F-7D5F43C6B6B7", "live"),
    "/game/nba/145f67f1-a4a1-4164-b38f-7d5f43c6b6b7?tab=live",
  );
});

test("every sport's game page mounts the same hub with its own sections", () => {
  for (const [file, sport] of [
    ["components/nba-game-detail.tsx", '"nba"'],
    ["components/sport/sport-game.tsx", "{sport}"],
    ["components/matchup-intelligence.tsx", '"nfl"'],
  ] as const) {
    const text = source(file);
    assert.match(text, new RegExp(`<GameHub\\s+sport=${sport.replace(/[{}]/g, "\\$&")}`), file);
    assert.match(text, /id: "zone"/, file);
    assert.match(text, /<GameZonePosts/, file);
  }
  // The NFL page's separate picks page now lands on the hub's Picks tab.
  assert.match(source("app/matchups/[slug]/picks/page.tsx"), /redirect\(gamePicksPath\(slug\)\)/);
  assert.match(source("components/matchup-intelligence.tsx"), /<OnDemandPicks gameId=\{row\.game\.id\} \/>/);
  assert.match(source("components/game-hub/on-demand-picks.tsx"), /window\.location\.hash === "#game-picks"/);
});

test("the hub's live tab and reads come from the shared live summary", () => {
  const hub = source("components/game-hub/game-hub.tsx");
  assert.match(hub, /\/api\/live\/game\?/);
  assert.match(hub, /id: "live"/);
  assert.match(hub, /id: "reads"/);
  assert.match(hub, /READ_SPORTS = new Set<LiveSport>\(\["nba", "nfl"\]\)/);
  // One page, every section visible: the bar jumps (#game-<id>), nothing is hidden behind a tab.
  assert.match(hub, /href=\{`#game-\$\{t\.id\}`\}/);
  assert.doesNotMatch(hub, /hidden=\{/);
  assert.match(hub, /if \(started\)/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hooprIndex, nflverseIndex } from "../src/lib/game-sim/replay-index";
import { NFL_ABBR } from "../src/lib/nfl-weekly-cards";
import { nflverseKey } from "../src/lib/game-sim/nflverse-replay";
import { nbaSeason } from "../src/lib/game-sim/nba-replay";
import { BACK } from "../src/lib/replay-links";

// The same real, credited samples the replay tests use (CC BY 4.0): nflverse PHI at DAL and
// hoopR / SportsDataverse IND at CLE.
const nfl = readFileSync(new URL("./nflverse-2026_12_PHI_DAL.csv", import.meta.url), "utf8");
const nba = readFileSync(new URL("./hoopr-nba-401910068.csv", import.meta.url), "utf8");
const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("the NFL list holds each finished game once, with the source's final, linking to a replay that finds it", () => {
  const games = nflverseIndex(nfl);
  assert.equal(games.length, 1);
  const [g] = games;
  assert.equal(g.sport, "nfl");
  assert.deepEqual([g.away.abbr, g.away.score, g.home.abbr, g.home.score], ["PHI", 39, "DAL", 38]);
  assert.equal(g.away.name, "Philadelphia Eagles");
  const url = new URL(g.href, "https://x.test");
  assert.equal(url.pathname, `/simulator/replay/${g.id}`);
  assert.equal(url.searchParams.get("from"), "/replays?sport=nfl");
  // The link's teams and start find this exact game in nflverse.
  const key = nflverseKey(NFL_ABBR, {
    away: url.searchParams.get("away")!,
    home: url.searchParams.get("home")!,
    start: url.searchParams.get("start")!,
  });
  assert.deepEqual(key && [key.away, key.home, key.date], ["PHI", "DAL", g.date]);
});

test("the NBA list holds each finished game once, with the source's final and a replay link", () => {
  const games = hooprIndex(nba);
  assert.equal(games.length, 1);
  const [g] = games;
  assert.deepEqual([g.id, g.away.abbr, g.away.score, g.home.abbr, g.home.score], ["401910068", "IND", 124, "CLE", 107]);
  assert.equal(g.home.name, "Cleveland Cavaliers");
  assert.equal(g.date, "2026-12-01");
  const url = new URL(g.href, "https://x.test");
  assert.equal(url.pathname, "/simulator/replay/nba/401910068");
  assert.equal(nbaSeason(url.searchParams.get("start")!), 2027);
  assert.equal(url.searchParams.get("from"), "/replays?sport=nba");
});

test("a game without an end-of-game row is not listed, and newer games come first", () => {
  assert.equal(nflverseIndex(nfl.split("\n").filter((l) => !l.includes("END GAME")).join("\n")).length, 0);
  assert.equal(hooprIndex(nba.split("\n").filter((l) => !l.includes(",End Game,")).join("\n")).length, 0);
  const [header, ...rest] = nba.split("\n");
  const end = rest.find((l) => l.includes(",End Game,"))!;
  const later = end.replace(/401910068/g, "401910099").replace(/2026-12-01T/, "2026-12-03T");
  assert.deepEqual(hooprIndex([header, end, later].join("\n")).map((g) => g.id), ["401910099", "401910068"]);
});

test("Game Replays is for members, read-only, credited, and reachable from NFL and NBA Home", () => {
  const route = source("app/api/simulator/replays/route.ts");
  assert.match(route, /replayAccess\(req\)/);
  assert.doesNotMatch(route, /\.(insert|upsert)\(|db\.from\(|\.storage\b|supabase/);
  const hub = source("components/game-sim/replays-hub.tsx");
  assert.match(hub, /useReplayAccess\(\)/);
  assert.match(hub, /Game replays are for members/);
  assert.match(hub, /found\.source\.provider/);
  assert.match(hub, /found\.source\.license/);
  assert.match(hub, /not picks · no predictions/);
  const entry = source("components/game-sim/replays-entry.tsx");
  assert.match(entry, /Checking replay access/);
  assert.match(entry, /href="\/membership">Sign in or check membership/);
  assert.match(source("components/desk.tsx"), /<ReplaysEntry sport="nfl" \/>/);
  assert.match(source("components/nba-home.tsx"), /<ReplaysEntry sport="nba" \/>/);
  // Home: the replay row sits between the sport chips and the tools, for members only.
  const home = source("components/home3/home3.tsx");
  assert.match(home, /<SportChips \/>\s*<ReplayRail \/>\s*<ToolRail \/>/);
  assert.match(home, /function ReplayRail\(\) \{\s*const access = useReplayAccess\(\);\s*if \(!access\) return null;/);
  // A replay opened from the list links back to it, and nowhere else new.
  assert.ok(BACK.test("/replays") && BACK.test("/replays?sport=nba"));
  assert.ok(!BACK.test("/replays?sport=nba&x=1") && !BACK.test("/replays?next=//evil.test"));
  assert.ok(BACK.test("/nba/games/ind-at-cle"));
  assert.ok(!BACK.test("/replays/x") && !BACK.test("https://evil.test/replays") && !BACK.test("//replays"));
  // The Simulator itself stays admin-only.
  assert.match(source("components/game-sim/simulator-preview.tsx"), /useIsAdmin\(\)/);
});

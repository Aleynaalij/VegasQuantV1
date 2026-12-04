import test from "node:test";
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseCsv } from "../src/lib/nfl-weekly-cards";
import {
  convertHoopr,
  hooprGameLines,
  hooprPbpUrl,
  nbaBox,
  nbaPlayText,
  nbaSeason,
  parseNbaReplay,
  shotFeet,
  type HooprInput,
  type HooprRow,
} from "../src/lib/game-sim/nba-replay";
import { seek } from "../src/lib/game-sim/playback";
import { kit, matchKits, NBA_COLORS } from "../src/lib/team-colors";

type Load = (url: string, context: object, next: (url: string, context: object) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { load: Load }) => void };
registerHooks({
  load(url, context, next) {
    if (url.endsWith(".css")) return { format: "commonjs", source: "", shortCircuit: true };
    return next(url, context);
  },
});

// Real rows for one finished game (IND at CLE, Dec 1 2026) from hoopR / SportsDataverse ESPN NBA
// play-by-play, CC BY 4.0, https://github.com/sportsdataverse/hoopR-nba-data. Only the columns the
// converter reads are kept, and ESPN's play text is cut to the words it reads ("assists",
// "blocks", "steals"). Nothing is edited or invented.
const csv = readFileSync(new URL("./hoopr-nba-401910068.csv", import.meta.url), "utf8");
const rows = parseCsv(csv) as unknown as HooprRow[];
const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const input = (over: Partial<HooprInput> = {}): HooprInput => ({
  gameId: "401910068",
  rows,
  kickoff: "2026-12-02T00:00:00Z",
  source: { url: hooprPbpUrl(2027), retrieved_at: "2026-12-04T12:00:00Z", content_hash: "sha256:test" },
  ...over,
});
const converted = () => {
  const r = convertHoopr(input());
  assert.ok(r.ok, r.ok ? "" : r.errors.join("\n"));
  return r;
};

test("a real hoopR game converts to a whole, valid replay ending on the source's final", () => {
  const { file, skipped } = converted();
  const r = parseNbaReplay(file);
  assert.ok(r.ok, r.ok ? "" : r.errors.join("\n"));
  assert.deepEqual(file.game.final, { home: 107, away: 124 });
  assert.deepEqual(file.game.teams.home, { id: "5", abbr: "CLE", name: "Cleveland Cavaliers" });
  assert.equal(file.game.teams.away.abbr, "IND");
  assert.deepEqual(file.source.provider, "hoopR / SportsDataverse");
  assert.equal(file.source.license, "CC BY 4.0");
  // Substitutions are left out of the replay, and counted.
  assert.ok(skipped > 0);
  assert.ok(file.events.every((e) => e.label !== "Substitution"));
  // Every quarter ends at 0:00.
  for (const q of [1, 2, 3, 4]) assert.equal(file.events.filter((e) => e.period === q).at(-1)!.clock_after_s, 0);
});

test("the box score counted from the plays adds up to the final score", () => {
  const { file } = converted();
  const box = nbaBox(file);
  const pts = { home: 0, away: 0 };
  for (const l of box) pts[l.team] += l.pts;
  assert.deepEqual(pts, file.game.final);
  // As of an earlier play, the box score only counts plays so far.
  const mid = Math.floor(file.events.length / 2);
  const midPts = nbaBox(file, mid).reduce((n, l) => n + l.pts, 0);
  const s = file.events[mid].score_after;
  assert.equal(midPts, s.home + s.away);
});

test("shots sit where they were taken: home shoots at the right basket, the away team at the left", () => {
  const { file } = converted();
  const shots = file.events.filter((e) => e.kind === "shot" && e.x != null);
  assert.ok(shots.length > 100);
  for (const e of shots) {
    assert.ok(Math.abs(e.x!) <= 47 && Math.abs(e.y!) <= 25);
  }
  const home = shots.filter((e) => e.team === "home");
  assert.ok(home.filter((e) => e.x! > 0).length / home.length > 0.95);
  // Threes are at least 22 feet out; nothing beyond the court is plotted.
  for (const e of shots.filter((e) => e.value === 3)) assert.ok(shotFeet(e)! >= 21, String(shotFeet(e)));
  // Rebounds, fouls and turnovers have no spot on the floor.
  for (const e of file.events.filter((e) => e.kind === "rebound" || e.kind === "foul" || e.kind === "turnover"))
    assert.equal(e.x, null);
});

test("players come from the source, with assists, blocks and steals credited to the right team", () => {
  const { file } = converted();
  const ids = new Set(rows.flatMap((r) => [r.athlete_id_1, r.athlete_id_2, r.athlete_id_3]));
  for (const e of file.events) for (const p of e.players) assert.ok(ids.has(p.id));
  const assisted = file.events.find((e) => e.players.some((p) => p.role === "assist"))!;
  assert.equal(assisted.players.find((p) => p.role === "assist")!.team, assisted.team);
  const blocked = file.events.find((e) => e.players.some((p) => p.role === "block"))!;
  assert.notEqual(blocked.players.find((p) => p.role === "block")!.team, blocked.team);
  assert.equal(blocked.made, false);
  const stolen = file.events.find((e) => e.players.some((p) => p.role === "steal"))!;
  assert.notEqual(stolen.players.find((p) => p.role === "steal")!.team, stolen.team);
  // The wording is written from the fields.
  assert.match(nbaPlayText(file, assisted), /makes .* · assist /);
});

test("an unfinished game, a mismatched final or a score that goes down is refused, not repaired", () => {
  const unfinished = convertHoopr(input({ rows: rows.slice(0, -1) }));
  assert.equal(unfinished.ok, false);
  assert.match((unfinished as { errors: string[] }).errors[0], /isn't over/);
  const wrong = rows.map((r) => (r.type_text === "End Game" ? { ...r, home_score: "110" } : r));
  const bad = convertHoopr(input({ rows: wrong }));
  assert.equal(bad.ok, false);
  assert.match((bad as { errors: string[] }).errors[0], /source final is 124-110/);
  // A shot (not a skipped substitution) after the home team has 10+ points, set back to 0.
  const i = rows.findIndex((r) => Number(r.home_score) >= 10 && r.shooting_play === "true");
  assert.ok(i > 0);
  const down = rows.map((r, j) => (j === i ? { ...r, home_score: "0" } : r));
  assert.equal(convertHoopr(input({ rows: down })).ok, false);
  assert.equal(convertHoopr(input({ gameId: "401999999" })).ok, false);
});

test("season labels and line filtering find the game in the season file", () => {
  assert.equal(nbaSeason("2026-12-02T00:00:00Z"), 2027);
  assert.equal(nbaSeason("2027-04-10T23:00:00Z"), 2027);
  assert.equal(nbaSeason("2026-10-21T23:30:00Z"), 2027);
  assert.equal(nbaSeason("not a date"), null);
  const lines = hooprGameLines(csv, "401910068")!;
  assert.equal(parseCsv(lines).length, rows.length);
  assert.equal(hooprGameLines(csv, "401910069"), null);
});

test("team kits keep numbers readable and don't put both teams in the same color", () => {
  for (const abbr of Object.keys(NBA_COLORS)) {
    const k = kit(NBA_COLORS, abbr);
    assert.notEqual(k.fill.toLowerCase(), k.text.toLowerCase(), abbr);
  }
  const k = matchKits(NBA_COLORS, "NY", "PHI"); // both #006BB6
  assert.notEqual(k.home.fill, k.away.fill);
});

test("the NBA replay screen shows the court, scoreboard, controls and the hoopR credit", async () => {
  const View = (await import("../src/components/game-sim/nba-replay-view")).default;
  const { file } = converted();
  const r = parseNbaReplay(file);
  assert.ok(r.ok);
  const start = renderToStaticMarkup(createElement(View, { replay: r.replay }));
  assert.match(start, /IND at CLE/);
  assert.doesNotMatch(start, /Final ·/);
  assert.match(start, /Skip to final/);
  for (const label of ["Previous play", "Play", "Next play", "Choose play", "Speed", "Reduce motion"])
    assert.match(start, new RegExp(`aria-label="${label}"`), label);
  const end = renderToStaticMarkup(
    createElement(View, { replay: r.replay, initial: seek(file.events.length - 1, file.events.length) }),
  );
  assert.match(end, /Final · IND 124, CLE 107/);
  assert.match(end, /class="nba-court"/);
  assert.match(end, /Play-by-play data:/);
  assert.match(end, new RegExp(`<a href="${hooprPbpUrl(2027)}"[^>]*>hoopR / SportsDataverse</a> \\(CC BY 4.0\\), collected from ESPN`));
  assert.match(end, /Not affiliated with or endorsed by the NBA, ESPN or SportsDataverse/);
  // Every shot through the final play is on the court.
  const shots = file.events.slice(0, -1).filter((e) => e.kind === "shot" && e.x != null).length;
  assert.equal((end.match(/class="nba-shot /g) ?? []).length, shots);
});

test("NBA replays are for members, read-only, and the hub offers them on NBA finals", () => {
  const route = source("app/api/simulator/replay/nba/route.ts");
  assert.match(route, /replayAccess\(req\)/);
  assert.match(route, /parseNbaReplay\(converted\.file\)/);
  assert.doesNotMatch(route, /\.(insert|upsert)\(|db\.from\(|\.storage\b|supabase/);
  const access = source("lib/replay-access-server.ts");
  assert.match(access, /rpc\("membership_status"\)/);
  assert.match(access, /allowed === true \|\| a\?\.admin === true/);
  const watch = source("components/game-hub/watch-replay.tsx");
  assert.match(watch, /sport === "nba" && game\.providerId/);
  assert.match(watch, /useReplayAccess\(\)/);
  assert.match(source("components/game-sim/nba-replay-screen.tsx"), /Game replays are for members/);
  assert.match(source("app/simulator/replay/nba/[gameId]/page.tsx"), /index: false/);
});

import test from "node:test";
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NFL_ABBR, parseCsv } from "../src/lib/nfl-weekly-cards";
import { parseReplay } from "../src/lib/game-sim/historical-replay";
import { seek } from "../src/lib/game-sim/playback";
import {
  convertNflverse,
  gameLines,
  NFLVERSE,
  nflverseKey,
  nflversePbpUrl,
  rosterFor,
  type ConvertInput,
  type PbpRow,
} from "../src/lib/game-sim/nflverse-replay";

type Load = (url: string, context: object, next: (url: string, context: object) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { load: Load }) => void };
registerHooks({
  load(url, context, next) {
    if (url.endsWith(".css")) return { format: "commonjs", source: "", shortCircuit: true };
    return next(url, context);
  },
});

// Real rows for one finished game (PHI at DAL, Nov 26 2026) from nflverse play-by-play,
// CC BY 4.0, https://github.com/nflverse/nflverse-data. Only the columns the converter reads are
// kept, and the source's play descriptions are removed except the markers it reads
// ("END QUARTER n", "END GAME", "BLOCKED"). Nothing is edited or invented.
const csv = readFileSync(new URL("./nflverse-2026_12_PHI_DAL.csv", import.meta.url), "utf8");
const rows = parseCsv(csv) as unknown as PbpRow[];
const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const input = (over: Partial<ConvertInput> = {}): ConvertInput => ({
  gameId: "2026_12_PHI_DAL",
  rows,
  kickoff: "2026-11-26T21:30:00Z",
  teams: {
    home: { id: "DAL", abbr: "DAL", name: "Dallas Cowboys" },
    away: { id: "PHI", abbr: "PHI", name: "Philadelphia Eagles" },
  },
  source: {
    url: nflversePbpUrl(2026),
    retrieved_at: "2026-12-04T12:00:00Z",
    content_hash: "sha256:test",
  },
  ...over,
});
const converted = () => {
  const r = convertNflverse(input());
  assert.ok(r.ok, r.ok ? "" : r.errors.join("\n"));
  return r;
};

test("a real nflverse game converts to a whole, valid replay ending on the source's final", () => {
  const { file } = converted();
  const r = parseReplay(file);
  assert.ok(r.ok, r.ok ? "" : r.errors.join("\n"));
  // The source's own final: PHI 39, DAL 38.
  assert.deepEqual(file.game.final, { home: 38, away: 39 });
  assert.deepEqual(file.events.at(-1)!.score_after, { home: 38, away: 39 });
  assert.equal(r.replay.run.mode, "historical_replay");
  assert.equal(r.replay.run.is_demo, false);
  assert.deepEqual(file.source && { p: file.source.provider, l: file.source.license }, { p: "nflverse", l: "CC BY 4.0" });
  // Every scoring change in the replay is a scoring change in the source.
  const changes = file.events.filter((e) => e.score_after.home + e.score_after.away > e.score_before.home + e.score_before.away);
  const total = (e: { score_after: { home: number; away: number } }) => e.score_after.home + e.score_after.away;
  assert.equal(changes.reduce((n, e) => n + total(e) - (e.score_before.home + e.score_before.away), 0), 77);
  // Four quarters, each ending at 0:00, clocks never running backwards (checked by parseReplay too).
  for (const q of [1, 2, 3, 4]) assert.equal(file.events.filter((e) => e.period === q).at(-1)!.clock_after_s, 0);
});

test("kickoffs belong to the kicking team and start from its 35", () => {
  const { file } = converted();
  const kicks = file.events.filter((e) => e.play_type === "kickoff");
  assert.ok(kicks.length > 5);
  // Opening kickoff: PHI (away) kicks from its own 35, which is x = 65 from DAL's goal line.
  assert.equal(kicks[0].possession, "away");
  assert.equal(kicks[0].ball_start_x, 65);
  const kicker = kicks[0].participants.find((p) => p.role === "kicker")!;
  const returner = kicks[0].participants.find((p) => p.role === "returner")!;
  assert.equal(kicker.team, "away");
  assert.equal(returner.team, "home");
  // Field positions are home-relative and always on the field.
  for (const e of file.events) {
    for (const x of [e.ball_start_x, e.ball_end_x]) if (x != null) assert.ok(x >= 0 && x <= 100);
  }
});

test("players and plays come from the source; no source prose is copied", () => {
  const { file } = converted();
  const ids = new Set(rows.flatMap((r) => Object.entries(r).filter(([k]) => k.endsWith("_player_id")).map(([, v]) => v)));
  for (const e of file.events) {
    assert.equal(e.text, undefined);
    for (const p of e.participants) assert.ok(ids.has(p.player_id), p.player_id);
  }
  // The blocked punt is shown as a blocked punt.
  assert.ok(file.events.some((e) => e.play_type === "punt_blocked"));
  // Timeouts carry no field position.
  for (const e of file.events.filter((e) => e.play_type === "timeout")) assert.equal(e.ball_start_x, null);
});

test("an unfinished game, a mismatched final or a score that goes down is refused, not repaired", () => {
  const unfinished = convertNflverse(input({ rows: rows.slice(0, -1) }));
  assert.equal(unfinished.ok, false);
  assert.match((unfinished as { errors: string[] }).errors[0], /isn't over/);

  const wrongFinal = rows.map((r) => (/^END GAME/.test(r.desc) ? { ...r, home_score: "41" } : r));
  const bad = convertNflverse(input({ rows: wrongFinal }));
  assert.equal(bad.ok, false);
  assert.match((bad as { errors: string[] }).errors[0], /source final is 39-41/);

  const i = rows.findIndex((r) => r.total_home_score === "7");
  const down = rows.map((r, j) => (j === i + 3 ? { ...r, total_home_score: "0" } : r));
  const dropped = convertNflverse(input({ rows: down }));
  assert.equal(dropped.ok, false);
  assert.match((dropped as { errors: string[] }).errors[0], /score goes down/);

  assert.equal(convertNflverse(input({ gameId: "2026_12_PHI_NYG" })).ok, false);
  assert.equal(convertNflverse(input({ gameId: "not-a-game" })).ok, false);
});

test("a hub game maps to its nflverse season, Eastern date and teams", () => {
  assert.deepEqual(
    nflverseKey(NFL_ABBR, { away: "Philadelphia Eagles", home: "Dallas Cowboys", start: "2026-11-26T21:30:00Z" }),
    { season: 2026, date: "2026-11-26", away: "PHI", home: "DAL" },
  );
  // A 8:20 pm ET kickoff is still that day in Eastern time, though it's the next day in UTC.
  assert.equal(nflverseKey(NFL_ABBR, { away: "Philadelphia Eagles", home: "Dallas Cowboys", start: "2026-11-27T01:20:00Z" })!.date, "2026-11-26");
  // January playoff games belong to the season that started in the fall.
  assert.equal(nflverseKey(NFL_ABBR, { away: "Los Angeles Rams", home: "Seattle Seahawks", start: "2027-01-17T21:30:00Z" })!.season, 2026);
  assert.equal(nflverseKey(NFL_ABBR, { away: "Fixture Owls", home: "Dallas Cowboys", start: "2026-11-26T21:30:00Z" }), null);
  const lines = gameLines(csv, { date: "2026-11-26", away: "PHI", home: "DAL" })!;
  assert.equal(parseCsv(lines).length, rows.length);
  assert.equal(gameLines(csv, { date: "2026-11-27", away: "PHI", home: "DAL" }), null);
});

test("the replay screen credits nflverse (CC BY 4.0) with a link", async () => {
  const SimulatorView = (await import("../src/components/game-sim/simulator-view")).default;
  const r = parseReplay(converted().file);
  assert.ok(r.ok);
  const { run, final, source: src } = r.replay;
  const html = renderToStaticMarkup(
    createElement(SimulatorView, {
      run,
      replay: { label: "Historical replay", final, source: src },
      initial: seek(run.events.length - 1, run.events.length),
    }),
  );
  assert.match(html, /Play-by-play data:/);
  assert.match(html, new RegExp(`<a href="${nflversePbpUrl(2026)}"[^>]*>nflverse</a> \\(CC BY 4.0\\)`));
  assert.match(html, /Not affiliated with or endorsed by the NFL or nflverse/);
  assert.match(html, /Final · PHI 39, DAL 38/);
  // A finished game shows no down and distance.
  assert.doesNotMatch(html, /(1st|2nd|3rd|4th) &amp; /);
  assert.equal(NFLVERSE.license, "CC BY 4.0");
});

test("the NFL replay route is for members, read-only and never stores anything", () => {
  const route = source("app/api/simulator/replay/route.ts");
  assert.match(route, /replayAccess\(req\)/);
  assert.match(route, /"Cache-Control": "private, no-store"|replayHeaders/);
  assert.doesNotMatch(route, /\.(insert|upsert)\(|db\.from\(|\.storage\b|supabase/);
  // The route checks the file it returns.
  assert.match(route, /parseReplay\(converted\.file\)/);
  const screen = source("components/game-sim/historical-replay.tsx");
  assert.match(screen, /\/api\/simulator\/replay/);
  assert.match(screen, /Authorization: `Bearer \$\{token\}`/);
  assert.match(screen, /useReplayAccess\(\)/);
  assert.match(screen, /Game replays are for members/);
});

test("players on the field wear their team colors and real jersey numbers", async () => {
  const roster = rosterFor(
    [{ gsis_id: rows.find((r) => r.passer_player_id)!.passer_player_id, jersey_number: "4", espn_id: "2577417" }],
    converted().file.events,
  );
  const id = Object.keys(roster)[0];
  assert.deepEqual(roster[id], { number: 4, espn_id: "2577417" });
  const SimulatorView = (await import("../src/components/game-sim/simulator-view")).default;
  const file = { ...converted().file, roster };
  const r = parseReplay(file);
  assert.ok(r.ok);
  const at = r.replay.run.events.findIndex((e) => e.participants.some((p) => p.player_id === id));
  const html = renderToStaticMarkup(
    createElement(SimulatorView, {
      run: r.replay.run,
      replay: { label: "Historical replay", final: r.replay.final, source: r.replay.source, roster: r.replay.roster },
      initial: seek(at, r.replay.run.events.length),
    }),
  );
  assert.match(html, /class="sim-jersey"/);
  assert.match(html, /class="sim-jersey-number"[^>]*>4</);
  // DAL's end zone and kit are DAL blue.
  assert.match(html, /fill:#003594/i);
  assert.match(html, /headshots\/nfl\/players\/full\/2577417\.png/);
});

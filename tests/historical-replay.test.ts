import test from "node:test";
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  FIXTURE_ID,
  MISSING_SOURCE,
  parseReplay,
  REPLAY_SCHEMA,
  replayFor,
  type Replay,
} from "../src/lib/game-sim/historical-replay";
import { board, finalScore, HOLD, PLAY_MS, seek, START, step, toggle } from "../src/lib/game-sim/playback";
import fixture from "../src/lib/game-sim/replay-fixture.json";

// Components import stylesheets; Node can't load CSS, so they load as empty modules here.
type Load = (url: string, context: object, next: (url: string, context: object) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { load: Load }) => void };
registerHooks({
  load(url, context, next) {
    if (url.endsWith(".css")) return { format: "commonjs", source: "", shortCircuit: true };
    return next(url, context);
  },
});

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const clone = () => JSON.parse(JSON.stringify(fixture));
const ready = (): Replay => {
  const r = replayFor(FIXTURE_ID);
  assert.equal(r.status, "ready");
  return (r as { replay: Replay }).replay;
};

test("the fixture is a whole, valid game between fictional teams, labeled as a fixture", () => {
  const r = parseReplay(fixture);
  assert.ok(r.ok, r.ok ? "" : r.errors.join("\n"));
  const { run, kind, source: src } = r.replay;
  assert.equal(kind, "fixture");
  assert.equal(src, null);
  // A fixture renders as a demo, never as a historical replay of a real game.
  assert.equal(run.mode, "demo");
  assert.equal(run.is_demo, true);
  assert.match(run.game.game_id, /^fixture-/);
  assert.match(run.game.teams.home.name, /^Fixture /);
  assert.match(run.game.teams.away.name, /^Fixture /);
  for (const e of run.events) for (const p of e.participants) assert.match(p.name, /^Fixture /);
  assert.match(run.replay.selection.description, /Not a real game/);
  // Four full quarters, each ending at 0:00.
  for (const q of [1, 2, 3, 4]) {
    const plays = run.events.filter((e) => e.period === q);
    assert.equal(plays[0].clock_before_s, 900, `Q${q} starts at 15:00`);
    assert.equal(plays.at(-1)!.clock_after_s, 0, `Q${q} ends at 0:00`);
  }
});

test("the final score is the last play's score, and a mismatch is rejected rather than repaired", () => {
  const { run, final } = ready();
  assert.deepEqual(finalScore(run), final);
  assert.deepEqual(final, fixture.game.final);
  const bad = clone();
  bad.game.final.home += 7;
  const r = parseReplay(bad);
  assert.equal(r.ok, false);
  assert.match((r as { errors: string[] }).errors.join(" "), /final score .* doesn't match the last play/);
});

test("the scoreboard reads Final only on the last play once it has finished", () => {
  const { run, final } = ready();
  const last = run.events.length - 1;
  assert.equal(board(run, START).final, false);
  assert.deepEqual(board(run, START).score, { home: 0, away: 0 });
  assert.equal(board(run, { index: last, progress: 0.5, playing: true }).final, false);
  const end = board(run, seek(last, run.events.length));
  assert.equal(end.final, true);
  assert.deepEqual(end.score, final);
  assert.equal(end.clock, 0);
});

test("playback advances play by play at the chosen speed and stops on the final play", () => {
  const n = 5;
  let s = toggle(START, n);
  assert.deepEqual(s, { index: 0, progress: 0, playing: true });
  // One play takes PLAY_MS × HOLD at 1×, half that at 2×.
  s = step(s, PLAY_MS * HOLD - 1, 1, n);
  assert.equal(s.index, 0);
  s = step(s, 2, 1, n);
  assert.equal(s.index, 1);
  const fast = step({ index: 0, progress: 0, playing: true }, (PLAY_MS * HOLD) / 2 + 1, 2, n);
  assert.equal(fast.index, 1);
  // A long frame (a backgrounded tab) can't run past the end.
  const end = step({ index: 0, progress: 0, playing: true }, PLAY_MS * HOLD * 50, 4, n);
  assert.deepEqual(end, { index: n - 1, progress: 1, playing: false });
  // Paused playback doesn't move.
  assert.deepEqual(step({ index: 2, progress: 0.3, playing: false }, 9999, 4, n), { index: 2, progress: 0.3, playing: false });
});

test("play/pause resumes from a finished play, pauses mid-play, and restarts from the end", () => {
  const n = 5;
  assert.deepEqual(toggle({ index: 2, progress: 1, playing: false }, n), { index: 3, progress: 0, playing: true });
  assert.deepEqual(toggle({ index: 2, progress: 0.4, playing: true }, n), { index: 2, progress: 0.4, playing: false });
  assert.deepEqual(toggle({ index: 2, progress: 1.2, playing: true }, n), { index: 2, progress: 1, playing: false });
  assert.deepEqual(toggle({ index: 4, progress: 1, playing: false }, n), { index: 0, progress: 0, playing: true });
});

test("scrubbing jumps to any play, shown finished and paused, and clamps out-of-range input", () => {
  const { run } = ready();
  const n = run.events.length;
  assert.deepEqual(seek(10, n), { index: 10, progress: 1, playing: false });
  assert.deepEqual(seek(-3, n), { index: 0, progress: 1, playing: false });
  assert.deepEqual(seek(n + 40, n), { index: n - 1, progress: 1, playing: false });
  assert.deepEqual(seek(Number.NaN, n), { index: 0, progress: 1, playing: false });
  // The score after scrubbing is the score after that play, never a later one.
  const mid = Math.floor(n / 2);
  assert.deepEqual(board(run, seek(mid, n)).score, run.events[mid].score_after);
  // Scrubbing back undoes the score.
  assert.deepEqual(board(run, seek(0, n)).score, run.events[0].score_after);
});

test("a link that doesn't name the game says so instead of guessing", () => {
  const r = replayFor("0d4b6a1e-0000-4000-8000-000000000000");
  assert.equal(r.status, "missing");
  assert.deepEqual((r as { reasons: readonly string[] }).reasons, MISSING_SOURCE);
  assert.match(MISSING_SOURCE.join(" "), /Open Watch Replay from a finished NFL game/);
});

test("the contract refuses unlabeled fixtures, sourceless replays and partial games", () => {
  const errorsOf = (f: unknown) => {
    const r = parseReplay(f);
    assert.equal(r.ok, false);
    return (r as { errors: string[] }).errors.join(" ");
  };
  const real = clone();
  real.game.game_id = "2026_01_fxo_fxf";
  assert.match(errorsOf(real), /fixture game id must start with "fixture-"/);
  const sourceless = clone();
  sourceless.kind = "source";
  assert.match(errorsOf(sourceless), /need provenance/);
  const posing = clone();
  posing.kind = "source";
  posing.source = {
    provider: "Example",
    license: "test",
    retrieved_at: "2026-01-02T00:00:00Z",
    url: "https://example.com/pbp",
    content_hash: "sha256:x",
  };
  assert.match(errorsOf(posing), /can't use a fixture game id/);
  const partial = clone();
  const scored = partial.events.findIndex((e: { score_before: { home: number; away: number } }) => e.score_before.home + e.score_before.away > 0);
  assert.ok(scored > 0);
  partial.events = partial.events.slice(scored).map((e: { sequence: number }, i: number) => ({ ...e, sequence: i }));
  assert.match(errorsOf(partial), /must start 0-0/);
  const gap = clone();
  gap.events.splice(5, 1);
  assert.match(errorsOf(gap), /sequence/);
  assert.match(errorsOf({ ...clone(), schema_version: "vq-game-sim/0.1" }), /schema_version/);
  assert.equal(fixture.schema_version, REPLAY_SCHEMA);
});

test("a source replay with provenance renders as a historical replay, not a demo", () => {
  const f = clone();
  f.kind = "source";
  f.game.game_id = "example-game";
  f.source = {
    provider: "Example licensed feed",
    license: "test license",
    retrieved_at: "2026-01-02T00:00:00Z",
    url: "https://example.com/pbp",
    content_hash: "sha256:abc",
  };
  const r = parseReplay(f);
  assert.ok(r.ok, r.ok ? "" : r.errors.join("\n"));
  assert.equal(r.replay.run.mode, "historical_replay");
  assert.equal(r.replay.run.is_demo, false);
  assert.equal(r.replay.run.artifact_hash, "sha256:abc");
});

test("the replay screen labels the fixture, shows the final score, and has every control", async () => {
  const SimulatorView = (await import("../src/components/game-sim/simulator-view")).default;
  const { run, final } = ready();
  const info = { final, label: "FIXTURE · not a real game", source: null };
  const html = renderToStaticMarkup(createElement(SimulatorView, { run, replay: info }));
  assert.match(html, /FIXTURE · not a real game/);
  assert.match(html, /Fixture Owls at Fixture Foxes/);
  // No spoiler at kickoff: the final score shows only once the last play has run.
  assert.doesNotMatch(html, /Final ·/);
  assert.match(html, /Skip to final/);
  const end = renderToStaticMarkup(
    createElement(SimulatorView, { run, replay: info, initial: seek(run.events.length - 1, run.events.length) }),
  );
  assert.match(end, new RegExp(`Final · FXO ${final.away}, FXF ${final.home}`));
  assert.match(end, /<b>Final<\/b>/);
  assert.doesNotMatch(end, /has the ball/);
  for (const label of ["Previous play", "Play", "Next play", "Choose play", "Speed", "Reduce motion"])
    assert.match(html, new RegExp(`aria-label="${label}"`), label);
  assert.match(html, new RegExp(`Play 1 of ${run.events.length}`));
  assert.match(html, /All \d+ plays/);
  // Simulation-only tabs and model lines don't apply to a replay.
  assert.doesNotMatch(html, /Ranges|Scenarios|seed |Runs 0 of 0/);
  // The simulator view without the replay prop is unchanged.
  const plain = renderToStaticMarkup(createElement(SimulatorView, { run }));
  assert.match(plain, /Ranges/);
  assert.doesNotMatch(plain, /Reduce motion/);
});

test("Watch Replay: members only, finals only; the simulator itself stays admin-only", () => {
  const hub = source("components/game-hub/game-hub.tsx");
  assert.match(hub, /<WatchReplay\s/);
  const watch = source("components/game-hub/watch-replay.tsx");
  assert.match(watch, /useReplayAccess\(\)/);
  assert.match(watch, /sport === "nfl"/);
  assert.match(watch, /state !== "post"/);
  assert.match(watch, /\/simulator\/replay\//);
  assert.match(watch, /new URLSearchParams\(q\)/);
  const page = source("components/game-sim/historical-replay.tsx");
  assert.match(page, /useReplayAccess\(\)/);
  assert.match(page, /Game replays are for members/);
  assert.match(source("components/game-sim/simulator-preview.tsx"), /useIsAdmin\(\)/);
  assert.match(source("app/simulator/replay/[gameId]/page.tsx"), /index: false/);
});

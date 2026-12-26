import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { oldIconPossible } from "../src/components/app-refresh-notice";

const read = (p: string) => readFileSync(p, "utf8");

test("the gold-icon notice is only for an installed app from before the gold release", () => {
  assert.equal(oldIconPossible("2026-09-01T00:00:00Z", true), true);
  assert.equal(oldIconPossible("2026-09-01T00:00:00Z", false), false, "a browser tab has no icon");
  assert.equal(oldIconPossible("2026-12-25T13:03:00Z", true), false, "a new account never had blue");
  assert.equal(oldIconPossible(undefined, true), false);
});

test("a new member can browse before finishing a profile; the Zone still requires one", () => {
  const gate = read("src/components/profile-setup-gate.tsx");
  assert.match(gate, /path === "\/feed" \|\| path === "\/community" \|\| path\.startsWith\("\/community\/"\)/);
  assert.match(gate, /const ask = required && \(mandatory \|\| !later\)/);
  assert.match(gate, /Not now · browse first/);
  assert.match(gate, /if \(!mandatory\) notNow\(\)/);
  // Deferring must release the marker that phone, alerts and the update notice wait on.
  assert.match(gate, /data-profile-required=\{ask\}/);
});

test("the welcome screen describes the current app in plain words", () => {
  const welcome = read("src/components/welcome.tsx");
  assert.doesNotMatch(welcome, /Vegas Quant Ultra|\$640|aspirational|Follow Along for free/);
  assert.match(welcome, /Each sport has one desk/);
  assert.match(welcome, /Know the limits/, "the risk section stays");
});

test("members following an old records link go Home; records stay owner-only", () => {
  const desk = read("src/components/desk.tsx");
  assert.match(desk, /if \(recordsPage && admin === false\) router\.replace\("\/"\)/);
  assert.match(desk, /if \(recordsPage && admin !== true\)/);
});

test("empty states and times read correctly", () => {
  assert.doesNotMatch(read("src/components/sport/college-market-watch.tsx"), /listed\s+below/);
  const fear = read("src/components/vegas-fear.tsx");
  assert.match(fear, /kickoff\(Date\.parse\(item\.start\)\)/);
  assert.match(read("src/components/membership.tsx"), /dateStyle: "medium", timeStyle: "short" \}\)\} ET/);
  const nhl = read("src/components/sport/nhl-dashboard.tsx");
  assert.match(nhl, /const coverage = allowed \? nhlFinderCoverageText\(/);
  assert.doesNotMatch(nhl, /hasn’t posted NHL player props/);
  const coverage = read("src/lib/nhl-finder-coverage.ts");
  assert.match(coverage, /current displayed FanDuel props/);
  assert.match(coverage, /Coverage incomplete/);
});

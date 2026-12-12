import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

// Mike (2026-11-28): the classic Home flashed first, then swapped to the new one. In production the
// server now renders the new Home for everyone; the client-side swap is gone from the home route.
test("production Home renders the new Home directly, with no client-side swap from classic", () => {
  const home = readFileSync("src/app/page.tsx", "utf8");
  const gate = home.indexOf("if (productionOwnerPreviewConfigured())");
  assert.ok(gate > 0);
  const branch = home.slice(gate, home.indexOf(";", gate) + 1);
  assert.match(branch, /<Home3Experience\s+schedule=\{schedule\}/);
  assert.doesNotMatch(home.slice(home.indexOf("const schedule ="), gate), /\bawait\b/);
  assert.doesNotMatch(branch, /VqLobby|ProductionOwnerExperience/);
  assert.doesNotMatch(home, /ProductionOwnerExperience/);
  // The redirect for old ?game= links still runs before any Home renders.
  assert.ok(home.indexOf('Object.hasOwn(query, "game")') < gate);
});

test("old /#home-games bookmarks still forward to the NFL game list from the new Home", () => {
  const home3 = readFileSync(
    "src/components/consumer/home3-experience.tsx",
    "utf8",
  );
  const lobby = readFileSync("src/components/vq-lobby.tsx", "utf8");
  for (const src of [home3, lobby]) assert.match(src, /<LegacyHashForward \/>/);
  const fwd = readFileSync("src/components/legacy-hash-forward.tsx", "utf8");
  assert.match(fwd, /window\.location\.hash !== "#home-games"/);
  assert.match(
    fwd,
    /window\.location\.replace\(`\/nfl\$\{window\.location\.search\}#home-games`\)/,
  );
});

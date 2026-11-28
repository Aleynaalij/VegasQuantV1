import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

// Mike (2026-11-28): "do the same for the Zone". In production the server renders the new Zone for
// everyone; the classic feed no longer renders first and swaps in the browser.
test("production Zone renders the new Zone directly, with no client-side swap from classic", () => {
  const zone = readFileSync("src/app/community/page.tsx", "utf8");
  const gate = zone.indexOf("productionOwnerPreviewConfigured() ?");
  assert.ok(gate > 0);
  const branch = zone.slice(gate, zone.indexOf(") : (", gate));
  assert.match(branch, /<Zone2Experience basePath="\/community" \/>/);
  assert.doesNotMatch(zone, /ProductionOwnerExperience/);
  // Old ?build= / ?saved= links still redirect before any Zone renders.
  assert.ok(zone.indexOf('Object.hasOwn(query, "build")') < gate);
  // Outside production the classic feed fallback stays.
  assert.match(zone.slice(zone.indexOf(") : (", gate)), /<CommunityFeed \/>/);
});

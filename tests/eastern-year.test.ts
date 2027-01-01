import test from "node:test";
import assert from "node:assert/strict";
import { easternYear } from "../src/lib/eastern-year";
import { readFileSync } from "node:fs";

test("the footer year is Eastern on the server and in the browser, whatever their zones", () => {
  // 02:00 UTC on Jan 1 is still 9 PM on Dec 31 in New York.
  assert.equal(easternYear(Date.parse("2027-01-01T02:00:00Z")), 2026);
  assert.equal(easternYear(Date.parse("2027-01-01T05:00:00Z")), 2027);
  assert.equal(easternYear(Date.parse("2026-07-01T03:59:00Z")), 2026);
  const ui = readFileSync("src/components/ui.tsx", "utf8");
  assert.doesNotMatch(ui, /getFullYear\(\)/, "no zone-dependent year in the shared shell");
  assert.match(ui, /© <CopyrightYear \/>JourneyBuilt/);
  const component = readFileSync("src/components/copyright-year.tsx", "utf8");
  assert.match(component, /const serverYear = \(\) => null;/);
  assert.match(component, /useSyncExternalStore<number \| null>\(subscribe, easternYear, serverYear\)/);
});

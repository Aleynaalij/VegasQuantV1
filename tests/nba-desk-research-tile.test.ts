import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { burgundyDesks } from "../src/components/burgundy-desk-index";

const home = readFileSync("src/components/nba-home.tsx", "utf8");

/** The framed NBA desk's Research tab, between its DeskResearch tags. */
function researchTab(source: string) {
  const start = source.indexOf('<DeskResearch sport="nba">');
  const end = source.indexOf("</DeskResearch>", start);
  assert.ok(start >= 0 && end > start, "NBA desk Research tab");
  return source.slice(start, end);
}

test("the NBA Research tile that opens /parlays is labeled Build a Lay, not Prop Finder", () => {
  const tab = researchTab(home);
  assert.match(
    tab,
    /href="\/parlays"\s+icon=\{ListChecks\}\s+title="Build a Lay"/,
  );
  assert.doesNotMatch(tab, /Prop Finder/);
  // The other Research tiles keep their destinations.
  assert.match(tab, /href="\/nba\/analysis"/);
  assert.match(tab, /href="\/nba\/rules"/);
});

test("the NBA desk names its props tab Prop Finder, like the top shortcut and /nba/props", () => {
  assert.deepEqual(
    burgundyDesks.nba.links.find(([label]) => label === "Prop Finder"),
    ["Prop Finder", "/nba/props"],
  );
  assert.match(home, /id: "props",\s+label: "Prop Finder"/);
  assert.match(home, /<NbaPropsBoard builder \/>/);
  assert.match(
    readFileSync("src/app/nba/props/page.tsx", "utf8"),
    /<NbaPropsBoard builder \/>/,
  );
});

test("the framed desk does not bring back the large duplicate Prop Finder promo", () => {
  assert.match(
    readFileSync("src/components/nba-desk.tsx", "utf8"),
    /<NbaHome\s+framed=\{burgundyPreview\}\s+showPropFinderPromo=\{!burgundyPreview\}\s*\/>/,
  );
  assert.equal((home.match(/<PropFinderLink \/>/g) || []).length, 1);
});

import test from "node:test";
import assert from "node:assert/strict";
import { dailyCardGroups } from "../src/lib/zone-daily-desks";

// Daily Cards lists only today's cards; desk navigation is the Sports Desk menu's job.

test("no cards means no sections; the NHL section stays only for the builder shortcut", () => {
  assert.deepEqual(dailyCardGroups([]), []);
  assert.deepEqual(dailyCardGroups([], true), [{ label: "NHL", pins: [] }]);
  assert.ok(dailyCardGroups([], true).every(group => !("href" in group)), "sections are labels, not desk links");
});

test("only sports with a card today get a section, in desk order, cards intact", () => {
  const pins = [
    { label: "3PT Volume", detail: "NBA · TheDealer", href: "/community?sport=nba&post=nhl#post-nhl" },
    { label: "CLE at BOS", detail: "NBA matchup", href: "/nba/matchup-sheet/1" },
    { label: "NFL research", detail: "NFL · TheDealer", href: "/community?sport=nfl&post=2" },
    { label: "Soccer research", detail: "Soccer · TheDealer", href: "/soccer?tab=research" },
    { label: "Other", detail: "Research", href: "/community?post=nba" },
  ];
  const groups = dailyCardGroups(pins);
  assert.deepEqual(groups.map(g => g.label), ["NFL", "NBA", "Soccer", "Research"]);
  assert.deepEqual(groups.find(g => g.label === "NBA")?.pins, [pins[0], pins[1]]);
  assert.deepEqual(groups.find(g => g.label === "NFL")?.pins, [pins[2]]);
  assert.deepEqual(groups.at(-1), { label: "Research", pins: [pins[4]] });
  assert.equal(groups.flatMap(g => g.pins).length, pins.length);
  assert.deepEqual(dailyCardGroups(pins, true).map(g => g.label), ["NFL", "NBA", "NHL", "Soccer", "Research"]);
});

test("NBA and NHL builders each keep their own section (Mike, Dec 29)", () => {
  assert.deepEqual(dailyCardGroups([], ["nba", "nhl"]), [{ label: "NBA", pins: [] }, { label: "NHL", pins: [] }]);
  assert.deepEqual(dailyCardGroups([], ["nba"]).map(g => g.label), ["NBA"]);
});

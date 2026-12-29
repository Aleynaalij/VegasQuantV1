import test from "node:test";
import assert from "node:assert/strict";
import { dailyDeskGroups } from "../src/lib/zone-daily-desks";

const expected = [
  ["NFL", "/nfl"], ["NBA", "/nba"], ["NHL", "/nhl"], ["NCAAB", "/ncaab"],
  ["Soccer", "/soccer"], ["UFC", "/ufc"], ["Boxing", "/boxing"],
];

test("all shipped desks remain linked without publication cards", () => {
  const groups = dailyDeskGroups([]);
  assert.deepEqual(groups.map(({ label, href }) => [label, href]), expected);
  assert.ok(groups.every(group => group.pins.length === 0));
});

test("real card deep links and order stay intact; new sport headings do not count as cards", () => {
  const pins = [
    { label: "3PT Volume", detail: "NBA · TheDealer", href: "/community?sport=nba&post=nhl#post-nhl" },
    { label: "NHL Cheat Sheet", detail: "Build your own", href: "/nhl?tab=cheat-sheet" },
    { label: "CLE at BOS", detail: "NBA matchup", href: "/nba/matchup-sheet/1" },
    { label: "NFL research", detail: "NFL · TheDealer", href: "/community?sport=nfl&post=2" },
    { label: "Soccer research", detail: "Soccer · TheDealer", href: "/soccer?tab=research" },
    { label: "Other", detail: "Research", href: "/community?post=nba" },
  ];
  const groups = dailyDeskGroups(pins);
  assert.deepEqual(groups.slice(0, 7).map(({ label, href }) => [label, href]), expected);
  assert.deepEqual(groups.find(g => g.label === "NBA")?.pins, [pins[0], pins[2]]);
  assert.deepEqual(groups.find(g => g.label === "NHL")?.pins, [pins[1]]);
  assert.deepEqual(groups.find(g => g.label === "NFL")?.pins, [pins[3]]);
  assert.deepEqual(groups.find(g => g.label === "Soccer")?.pins, [pins[4]]);
  assert.deepEqual(groups.at(-1), { label: "Research", href: null, pins: [pins[5]] });
  assert.equal(groups.flatMap(g => g.pins).length, pins.length);
});

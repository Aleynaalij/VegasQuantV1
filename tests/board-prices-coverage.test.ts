import test from "node:test";
import assert from "node:assert/strict";
import { sameName } from "../supabase/functions/sports-sync/normalize";
import { divisionOneMatchup, NCAAB_DIVISION_ONE } from "../src/lib/ncaab-division-one";
import { boardPriceCurrent, boardPriceLastSeen } from "../src/lib/home3";

// Book spelling (The Odds API) vs ESPN schedule spelling, from the Dec 29 slate.
const pairs: [string, string][] = [
  ["Florida St Seminoles", "Florida State Seminoles"],
  ["Oklahoma St Cowboys", "Oklahoma State Cowboys"],
  ["Coppin St Eagles", "Coppin State Eagles"],
  ["South Carolina St Bulldogs", "South Carolina State Bulldogs"],
  ["Mt. St. Mary's Mountaineers", "Mount St. Mary's Mountaineers"],
  ["Albany Great Danes", "UAlbany Great Danes"],
  ["Seattle Redhawks", "Seattle U Redhawks"],
  ["LIU Sharks", "Long Island University Sharks"],
  ["Miss Valley St Delta Devils", "Mississippi Valley State Delta Devils"],
  ["Prairie View Panthers", "Prairie View A&M Panthers"],
  ["Texas A&M-CC Islanders", "Texas A&M-Corpus Christi Islanders"],
  ["San Diego St Aztecs", "San Diego State Aztecs"],
];

test("college book names match the scheduled ESPN team", () => {
  for (const [book, espn] of pairs) assert.ok(sameName(espn, book, "ncaab"), `${book} = ${espn}`);
});

test("college matching never joins different schools", () => {
  assert.ok(!sameName("Florida Gators", "Florida St Seminoles", "ncaab"));
  assert.ok(!sameName("St. John's Red Storm", "John's State Red Storm", "ncaab"));
  assert.ok(sameName("St. John's Red Storm", "St. John's Red Storm", "ncaab"));
  assert.ok(!sameName("Albany Great Danes", "Albany State Golden Rams", "ncaab"));
  // Only college gets the aliases.
  assert.ok(!sameName("Florida State Seminoles", "Florida St Seminoles", "nhl"));
});

test("Home keeps Division I college games only", () => {
  assert.ok(NCAAB_DIVISION_ONE.size >= 340);
  assert.ok(divisionOneMatchup("183", "52")); // Syracuse at Florida State
  assert.ok(divisionOneMatchup("112358", "57")); // LIU at Florida
  assert.ok(!divisionOneMatchup("108842", "2349")); // Emerson at UMass Lowell
  assert.ok(!divisionOneMatchup(undefined, "52"));
});

test("a board price holds until tip-off, then leaves", () => {
  const start = Date.parse("2026-12-29T23:00:00Z");
  const g = { start: new Date(start).toISOString(), phase: "upcoming", tbd: false, status: "STATUS_SCHEDULED" } as never;
  const price = { observed: start - 6 * 3600000, expiresAt: start };
  assert.ok(boardPriceCurrent(g, price, start - 60000), "a six-hour-old price still shows a minute before tip");
  assert.ok(!boardPriceCurrent(g, price, start + 1));
});


test("retained price labels show exact Eastern observation time, including prior date", () => {
 const now=Date.parse("2026-12-29T10:00:00Z");
 assert.equal(boardPriceLastSeen(Date.parse("2026-12-29T07:30:00Z"),now),"FD · Last seen 2:30 AM ET");
 assert.equal(boardPriceLastSeen(Date.parse("2026-12-29T02:30:00Z"),now),"FD · Last seen 12/28 9:30 PM ET");
});

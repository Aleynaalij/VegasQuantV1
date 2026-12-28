import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import sharp from "sharp";
import {
  canonicalCode,
  emblemKey,
  emblemLook,
  emblemModel,
  emblemSvg,
  emblemSvgBody,
  PALETTES,
} from "../src/lib/team-emblem";

const NFL = "ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LV LAC LAR MIA MIN NE NO NYG NYJ PHI PIT SF SEA TB TEN WAS".split(" ");
const NBA = "ATL BOS BKN CHA CHI CLE DAL DEN DET GSW HOU IND LAC LAL MEM MIA MIL MIN NOP NYK OKC ORL PHI PHX POR SAC SAS TOR UTA WAS".split(" ");
const NHL = "ANA BOS BUF CAR CBJ CGY CHI COL DAL DET EDM FLA LAK MIN MTL NJD NSH NYI NYR OTT PHI PIT SEA SJS STL TBL TOR UTA VAN VGK WPG WSH".split(" ");

test("one key per team across screens: codes, provider aliases and full names agree", () => {
  // Home/desks (abbreviation), ESPN live scores (ESPN code), name-only screens.
  const celtics = [
    { name: "Boston Celtics", abbr: "BOS", sport: "nba" },
    { name: "Boston Celtics", abbr: null, sport: "nba" },
    { name: "Celtics", abbr: "bos", sport: "NBA" },
    { name: "Boston Celtics", abbr: "BOS", sport: "nba", espnId: 2 },
  ];
  assert.deepEqual(new Set(celtics.map(emblemKey)), new Set(["nba:BOS"]));
  for (const [sport, alias, code, name] of [
    ["nba", "GS", "GSW", "Golden State Warriors"],
    ["nba", "NY", "NYK", "New York Knicks"],
    ["nba", "UTAH", "UTA", "Utah Jazz"],
    ["nba", "WSH", "WAS", "Washington Wizards"],
    ["nfl", "wsh", "WAS", "Washington Commanders"],
    ["nfl", "JAC", "JAX", "Jacksonville Jaguars"],
    ["nhl", "TB", "TBL", "Tampa Bay Lightning"],
    ["nhl", "NJ", "NJD", "New Jersey Devils"],
    ["nhl", "LA", "LAK", "Los Angeles Kings"],
  ]) {
    const key = `${sport}:${code}`;
    assert.equal(emblemKey({ name: "x", abbr: alias, sport }), key, alias);
    assert.equal(emblemKey({ name: name, abbr: null, sport }), key, name);
    assert.equal(emblemModel({ name: "x", abbr: alias, sport }).label, code, "canonical label");
  }
  // Same code, different league: different team.
  assert.notEqual(emblemKey({ name: "Boston", abbr: "BOS", sport: "nba" }), emblemKey({ name: "Boston", abbr: "BOS", sport: "nhl" }));
});

test("college and soccer teams are identified only by ESPN team ID; never by event or bare name", () => {
  assert.equal(emblemKey({ name: "Kentucky Wildcats", abbr: "UK", sport: "ncaab", espnId: "96" }), "ncaab:espn:96");
  assert.equal(emblemKey({ name: "Kentucky", abbr: "UK", sport: "ncaab", espnId: 96 }), "ncaab:espn:96");
  assert.equal(emblemKey({ name: "Arsenal", abbr: "ARS", sport: "soccer", espnId: "359" }), "soccer:espn:359");
  // Not an ESPN team ID (a namespaced or event id): rejected, and the team is shown neutral.
  assert.equal(emblemKey({ name: "Arsenal", sport: "soccer", espnId: "soccer:espn:401" }), null);
  // Ambiguous bare names never claim an identity: two different "Miami"s both stay neutral.
  for (const name of ["Miami", "Miami (OH)", "Western Illinois"]) {
    const m = emblemModel({ name, sport: "ncaab" });
    assert.equal(m.unknown, true, name);
    assert.equal(m.key, null);
  }
  assert.equal(emblemModel({ name: "Western Illinois", sport: "ncaab" }).label, "WI");
  // An unrecognised pro-league code is neutral too, with its letters, not a hashed look.
  const m = emblemModel({ name: "Team LeBron", abbr: "LEB", sport: "nba" });
  assert.deepEqual([m.unknown, m.label], [true, "LEB"]);
});

test("the same club reads the same on every soccer screen and either side of the match", () => {
  // Slate/desk row (SportGame: provider_id + ESPN abbreviation), match page (parsed ESPN team
  // id + abbreviation), live scoreboard (LiveTeam.espnId), player card kit (club id + abbr).
  const screens = [
    { name: "Arsenal", abbr: "ARS", sport: "soccer", espnId: "359" },
    { name: "Arsenal", abbr: "ARS", sport: "soccer", espnId: 359 },
    { name: "Arsenal FC", abbr: "ars", sport: "soccer", espnId: "359" },
  ];
  const models = screens.map((x) => emblemModel(x));
  assert.deepEqual(new Set(models.map((m) => m.key)), new Set(["soccer:espn:359"]));
  assert.deepEqual(new Set(models.map((m) => m.label)), new Set(["ARS"]));
  assert.equal(new Set(models.map((m) => JSON.stringify(m.unknown ? m : [m.field, m.accent, m.shape, m.motif]))).size, 1);
  // Home vs away is presentation only: the identity is the club.
  assert.equal(emblemKey({ name: "Arsenal", abbr: "ARS", sport: "soccer", espnId: "359" }), emblemKey({ name: "Arsenal", abbr: "ARS", sport: "soccer", espnId: "359" }));
  assert.notEqual(emblemKey({ name: "Chelsea", abbr: "CHE", sport: "soccer", espnId: "363" }), "soccer:espn:359");
});

test("placeholders are unknown and get the neutral VQ emblem", () => {
  for (const name of ["", "TBD", "tba", "Unknown", "To Be Determined"]) assert.equal(emblemKey({ name, sport: "nfl" }), null);
  assert.equal(emblemKey({ name: "To Be Determined", abbr: "TBD", sport: "nfl" }), null);
  assert.equal(emblemKey({ name: "TBD", abbr: "UNK", sport: "nhl" }), null);
  assert.equal(emblemModel({ name: "TBD", abbr: "TBD", sport: "nba" }).unknown, true);
  // A real name with a placeholder abbreviation is still that team.
  assert.equal(emblemKey({ name: "Boston Celtics", abbr: "TBD", sport: "nba" }), "nba:BOS");
});

test("every team in each code league looks different from the others", () => {
  for (const [sport, codes] of [["nfl", NFL], ["nba", NBA], ["nhl", NHL]] as const) {
    assert.ok(codes.every((c) => canonicalCode(sport, c) === c));
    const looks = new Set(codes.map((c) => JSON.stringify(emblemLook(`${sport}:${c}`))));
    assert.equal(looks.size, codes.length, sport);
  }
});

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
test("every palette keeps the identifier readable (4.5:1 or better)", () => {
  for (const [field, , ink] of PALETTES) {
    const [a, b] = [lum(field), lum(ink)].sort((x, y) => y - x);
    assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${field} on ${ink}`);
  }
});

test("export SVG: escaped text, unique clip ids per document, renders to PNG", async () => {
  const hostile = emblemSvgBody({ name: "<script>&\"", sport: "ncaab" }, "a");
  assert.doesNotMatch(hostile, /<script|&"/);
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">${[
    emblemSvgBody({ name: "Boston Celtics", abbr: "BOS", sport: "nba" }, "sheet-0"),
    emblemSvgBody({ name: "Boston Celtics", abbr: "BOS", sport: "nba" }, "sheet-1"),
  ].map((b, i) => `<g transform="translate(${i * 100} 0) scale(2.5)">${b}</g>`).join("")}</svg>`;
  const ids = [...doc.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(ids.length, 2);
  assert.equal(new Set(ids).size, 2);
  const png = await sharp(Buffer.from(doc)).png().toBuffer();
  const { width, height } = await sharp(png).metadata();
  assert.deepEqual([width, height], [200, 100]);
  const px = await sharp(png).extract({ left: 50, top: 50, width: 1, height: 1 }).raw().toBuffer();
  assert.ok(px[3] > 0, "the emblem actually draws");
  assert.match(emblemSvg({ name: "TBD", sport: "nfl" }), /VQ<\/text>/);
});

test("emblems are drawn locally: no image fetch, no league or club marks, no react-dom/server", () => {
  for (const file of ["src/components/team-badge.tsx", "src/lib/team-emblem.ts"]) {
    const src = readFileSync(file, "utf8");
    assert.doesNotMatch(src, /<img|<image|https?:\/\/(?!www\.w3\.org\/2000\/svg)|fetch\(|espncdn|logo/i, file);
  }
  assert.doesNotMatch(readFileSync("src/lib/nba-matchup-sheet-svg.ts", "utf8"), /react-dom\/server/);
});

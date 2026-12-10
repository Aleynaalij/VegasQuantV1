import assert from "node:assert/strict";
import test from "node:test";
import {
  faceInitials,
  faceKey,
  faceText,
  findFaces,
} from "../src/lib/zone-faces";

test("faceKey drops accents, punctuation and suffixes", () => {
  assert.equal(faceKey("Luka Dončić"), "luka doncic");
  assert.equal(faceKey("Jaren Jackson Jr."), "jaren jackson");
  assert.equal(faceKey("Karl-Anthony Towns"), "karl anthony towns");
  assert.equal(faceKey("De'Aaron Fox"), "deaaron fox");
});

test("finds NBA players in a post, in order, with ESPN headshots", () => {
  const f = findFaces(
    "Karl-Anthony Towns Over 12.5 rebounds; Jalen Brunson under 26.5",
    "nba",
  );
  assert.deepEqual(
    f.map((x) => x.name),
    ["Karl-Anthony Towns", "Jalen Brunson"],
  );
  assert.equal(
    f[1].src,
    "https://a.espncdn.com/i/headshots/nba/players/full/3934672.png",
  );
});

test("NHL faces use NHL.com tricodes; a sport tag limits the pool", () => {
  const [mcdavid] = findFaces("Connor McDavid over 1.5 points", "nhl");
  assert.equal(
    mcdavid.src,
    "https://assets.nhle.com/mugs/nhl/20262027/EDM/8478402.png",
  );
  const [celebrini] = findFaces("Macklin Celebrini anytime goal", "nhl");
  assert.match(celebrini.src, /\/SJS\/8484801\.png$/);
  assert.deepEqual(findFaces("Connor McDavid over 1.5 points", "nba"), []);
});

test("untagged posts try every sport; unknown names, duplicates and the limit", () => {
  assert.equal(
    findFaces("Jalen Brunson and Connor McDavid", "general").length,
    2,
  );
  assert.deepEqual(findFaces("Some Random Guy had a night", null), []);
  assert.equal(
    findFaces("Jalen Brunson, Jalen Brunson again", "nba").length,
    1,
  );
  assert.equal(
    findFaces("Jalen Brunson Josh Hart Mikal Bridges OG Anunoby", "nba", 3)
      .length,
    3,
  );
  assert.equal(faceInitials("Karl-Anthony Towns"), "KT");
});

test("faces come from what a post is about: title and legs, not players named in passing", () => {
  // The real Pacers @ Bulls cheat sheet: no player in the title; its body features one prop line.
  const sheet = faceText(
    "NBA Matchup Cheat Sheet · Indiana Pacers @ Chicago Bulls",
    [],
    "VEGAS QUANT · NBA · RESEARCH ONLY\nFANDUEL · 8:30 AM ET\nKelly Oubre Jr.: 13.5 points (8:29 AM ET).",
  );
  assert.deepEqual(findFaces(sheet, "nba"), []);
  // A prop post names its player in the title; legs name theirs.
  assert.equal(
    findFaces(
      faceText(
        "Jalen Brunson Over 24.5 points",
        [],
        "Kelly Oubre Jr. also plays",
      ),
      "nba",
    ).length,
    1,
  );
  assert.equal(
    findFaces(
      faceText("My lay", ["Josh Hart over 9.5 rebounds"], "Mikal Bridges note"),
      "nba",
    )[0]?.name.toLowerCase(),
    "josh hart",
  );
  // An untitled member post is all body, so its body still counts.
  assert.equal(
    findFaces(
      faceText("Community post", [], "Jalen Brunson is cooking tonight"),
      "nba",
    ).length,
    1,
  );
});

// Mike, Dec 9: the Zone labelled McDavid's face "Connor Mcdavid".
test("Mc names keep their second capital, in every sport", () => {
  assert.equal(
    findFaces("Connor McDavid anytime goal", "nhl")[0]?.name,
    "Connor McDavid",
  );
  assert.equal(
    findFaces("Christian McCaffrey over 85.5 rushing", "nfl")[0]?.name,
    "Christian McCaffrey",
  );
  assert.equal(
    findFaces("Jack Hughes to score", "nhl")[0]?.name,
    "Jack Hughes",
  );
});

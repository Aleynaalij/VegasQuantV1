import test from "node:test";
import assert from "node:assert/strict";
import {
  crestUrl,
  identify,
  roster,
  soccerCards,
  type RosterEntry,
} from "../src/lib/soccer-player-cards";
import type { MatchProps, PropRow } from "../src/lib/soccer-desk";
import type { SportGame, SportTeam } from "../src/lib/sport-contract";
import { faceKey } from "../src/lib/zone-faces";

// Synthetic clubs, players and prices only.
const team = (id: string, abbr: string): SportTeam => ({
  id: `soccer:espn:${id}`,
  provider_id: id,
  name: abbr,
  short_name: abbr,
  abbreviation: abbr,
});
const game = (id: string, home: SportTeam, away: SportTeam): SportGame => ({
  id,
  sport: "soccer",
  provider_id: id,
  slug: id,
  home,
  away,
  start_time: "2026-12-12T15:00:00Z",
  start_time_tbd: false,
  season: 2026,
  season_type: 1,
  venue: null,
  neutral_site: null,
  status: "STATUS_SCHEDULED",
  completed: false,
  away_score: null,
  home_score: null,
  source: { url: "x", sha256: "x", retrieved_at: "2026-12-12T00:00:00Z" },
  updated_at: "2026-12-12T00:00:00Z",
});
const row = (
  player: string,
  price: number,
  line: number | null = null,
  book = "Book A",
): PropRow => {
  const q = { book, price, observedAt: "2026-12-12T10:00:00Z" };
  return {
    player,
    line,
    best: q,
    quotes: [q],
    implied: price > 0 ? 100 / (price + 100) : -price / (-price + 100),
  };
};
const props = (scorers: PropRow[], shots: PropRow[] = []): MatchProps => ({
  scorers,
  shots,
});

const A = team("9001", "AAA"),
  B = team("9002", "BBB"),
  C = team("9003", "CCC");
const g1 = game("g1", A, B);
const clubs = new Map<string, RosterEntry[]>([
  [faceKey("Pat Photo"), [{ id: "501", club: "9001", photo: true }]],
  [faceKey("Nia Nophoto"), [{ id: "502", club: "9002", photo: false }]],
  // Same name at both clubs in g1: ambiguous, so no face or club.
  [
    faceKey("Sam Same"),
    [
      { id: "503", club: "9001", photo: true },
      { id: "504", club: "9002", photo: true },
    ],
  ],
  // Rostered at a club outside this match.
  [faceKey("Otto Other"), [{ id: "505", club: "9003", photo: true }]],
]);

test("photo, crest and club only for one unambiguous roster entry in this match", () => {
  const cards = soccerCards(
    [g1],
    new Map([
      [
        "g1",
        props([
          row("Pat Photo", 150),
          row("Nia Nophoto", 200),
          row("Sam Same", 250),
          row("Otto Other", 300),
          row("Una Unknown", 350),
        ]),
      ],
    ]),
    12,
    clubs,
  );
  const by = Object.fromEntries(cards.map((c) => [c.player, c]));
  assert.equal(
    by["Pat Photo"].photo,
    "https://a.espncdn.com/i/headshots/soccer/players/full/501.png",
  );
  assert.equal(by["Pat Photo"].crest, crestUrl("9001"));
  assert.deepEqual(by["Pat Photo"].club, {
    id: "9001",
    abbr: "AAA",
    side: "home",
  });
  assert.equal(by["Nia Nophoto"].photo, null);
  assert.equal(by["Nia Nophoto"].crest, crestUrl("9002"));
  assert.equal(by["Nia Nophoto"].club?.side, "away");
  for (const name of ["Sam Same", "Otto Other", "Una Unknown"]) {
    assert.equal(by[name].photo, null, name);
    assert.equal(by[name].crest, null, name);
    assert.equal(by[name].club, null, name);
    assert.ok(by[name].scorer, `${name} keeps his price`);
  }
});

test("accents and hyphens in book names still match the roster", () => {
  const m = new Map([
    [faceKey("José Núñez-Ruiz"), [{ id: "506", club: "9001", photo: false }]],
  ]);
  assert.equal(identify("Jose Nunez Ruiz", g1, m)?.e.id, "506");
});

test("most likely scorers first, shots-only players after, capped", () => {
  const g2 = game("g2", C, B);
  const cards = soccerCards(
    [g1, g2],
    new Map([
      [
        "g1",
        props(
          [row("Low Odds", 400), row("Fav One", 120)],
          [row("Shot Only", -150, 0.5)],
        ),
      ],
      ["g2", props([row("Fav Two", 110)])],
    ]),
    12,
    clubs,
  );
  assert.deepEqual(
    cards.map((c) => c.player),
    ["Fav Two", "Fav One", "Low Odds", "Shot Only"],
  );
  assert.equal(cards[3].scorer, null);
  assert.equal(cards[3].shots?.line, 0.5);
  assert.equal(
    soccerCards(
      [g1, g2],
      new Map([["g2", props([row("Fav Two", 110), row("X Y", 200)])]]),
      1,
      clubs,
    ).length,
    1,
  );
});

test("a scorer card carries his lowest shots line from the same match only", () => {
  const g2 = game("g2", C, B);
  const cards = soccerCards(
    [g1, g2],
    new Map([
      [
        "g1",
        props(
          [row("Pat Photo", 150)],
          [row("Pat Photo", 300, 1.5), row("Pat Photo", -120, 0.5, "Book B")],
        ),
      ],
      ["g2", props([], [row("Pat Photo", 500, 2.5)])],
    ]),
    12,
    clubs,
  );
  const pat = cards.filter((c) => c.player === "Pat Photo");
  assert.equal(pat[0].gameId, "g1");
  assert.equal(pat[0].shots?.line, 0.5);
  assert.equal(pat[0].shots?.best.book, "Book B");
  // g2 lists him only for shots: a separate shots-only card for that match.
  assert.equal(pat[1].gameId, "g2");
  assert.equal(pat[1].scorer, null);
});

test("no prices, no cards", () => {
  assert.deepEqual(soccerCards([g1], new Map(), 12, clubs), []);
});

test("crest URLs only for numeric ESPN club ids", () => {
  assert.equal(
    crestUrl("359"),
    "https://a.espncdn.com/i/teamlogos/soccer/500/359.png",
  );
  assert.equal(crestUrl("../x"), null);
});

test("the shipped ESPN roster registry loads with ids and clubs", () => {
  const r = roster();
  assert.ok(r.size > 300);
  for (const list of r.values())
    for (const e of list) {
      assert.match(e.id, /^\d+$/);
      assert.match(e.club, /^\d+$/);
    }
});

test("a fuller or shorter form of the name matches one player at these two clubs", () => {
  const m = new Map<string, RosterEntry[]>([
    [faceKey("Ola Nord"), [{ id: "601", club: "9001", photo: false }]],
    [faceKey("Rui Costa Lima"), [{ id: "602", club: "9002", photo: false }]],
  ]);
  // Book prints a middle name ESPN leaves out, and the reverse.
  assert.equal(identify("Ola Braut Nord", g1, m)?.e.id, "601");
  assert.equal(identify("Rui Lima", g1, m)?.e.id, "602");
  // One word in common is not enough.
  assert.equal(identify("Nord", g1, m), null);
});

test("a first-name spelling variant matches on surname and initial", () => {
  const m = new Map<string, RosterEntry[]>([
    [faceKey("Brenden Vale"), [{ id: "611", club: "9001", photo: false }]],
  ]);
  assert.equal(identify("Brendan Vale", g1, m)?.e.id, "611");
  assert.equal(identify("Kevin Vale", g1, m), null, "different initial");
});

test("a loose match that fits two players at these clubs shows no face", () => {
  const m = new Map<string, RosterEntry[]>([
    [faceKey("Jon Moss"), [{ id: "621", club: "9001", photo: true }]],
    [faceKey("Jake Moss"), [{ id: "622", club: "9002", photo: true }]],
    [faceKey("Ana Ruiz Gil"), [{ id: "623", club: "9001", photo: true }]],
    [faceKey("Ana Gil"), [{ id: "624", club: "9002", photo: true }]],
  ]);
  assert.equal(identify("Joe Moss", g1, m), null);
  // Both "Ana Ruiz Gil" and "Ana Gil" are inside this fuller name: no face.
  assert.equal(identify("Ana Maria Ruiz Gil", g1, m), null);
  assert.equal(
    identify("Ana Gil Ruiz", g1, m),
    null,
    "both Ana Ruiz Gil and Ana Gil fit",
  );
});

test("loose matches never reach a club outside this match", () => {
  const m = new Map<string, RosterEntry[]>([
    [faceKey("Ola Nord"), [{ id: "631", club: "9003", photo: true }]],
  ]);
  assert.equal(identify("Ola Braut Nord", g1, m), null);
  assert.equal(identify("Oliver Nord", g1, m), null);
});

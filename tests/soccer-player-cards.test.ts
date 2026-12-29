import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  verifiedSoccerClubId,
  identify,
  roster,
  soccerCards,
  type RosterEntry,
  clubColor,
  shirtName,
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
  combined: [],
  assists: [],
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

test("photo and club only for one unambiguous roster entry with a verified match club", () => {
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
  assert.deepEqual(by["Pat Photo"].club, {
    id: "9001",
    abbr: "AAA",
    side: "home",
    color: null,
    number: null,
  });
  assert.equal(by["Nia Nophoto"].photo, null);
  assert.equal(by["Nia Nophoto"].club?.id, "9002");
  assert.equal(by["Nia Nophoto"].club?.side, "away");
  for (const name of ["Sam Same", "Otto Other", "Una Unknown"]) {
    assert.equal(by[name].photo, null, name);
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

test("only canonical numeric ESPN club identities can supply an emblem or player photo", () => {
  assert.equal(verifiedSoccerClubId(A), "9001");
  assert.equal(verifiedSoccerClubId({ ...A, id: "soccer:other:9001" }), null);
  assert.equal(verifiedSoccerClubId({ ...A, id: "soccer:espn:9002" }), null);
  assert.equal(verifiedSoccerClubId(team("../x", "AAA")), null);
  const bad = game("g1", { ...A, id: "soccer:other:9001" }, B);
  const cards = soccerCards([bad], new Map([["g1", props([row("Pat Photo", 150), row("Nia Nophoto", 200)])]]), 12, clubs);
  const by = Object.fromEntries(cards.map(c => [c.player, c]));
  assert.equal(by["Pat Photo"].club, null);
  assert.equal(by["Pat Photo"].photo, null);
  assert.equal(by["Pat Photo"].scorer?.best.price, 150);
  assert.equal(by["Nia Nophoto"].club?.id, "9002");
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

test("no-photo cards: shirt name keeps particles, club colour and number come from the ESPN registry", () => {
  assert.equal(shirtName("Erling Braut Haaland"), "Haaland");
  assert.equal(shirtName("Virgil van Dijk"), "van Dijk");
  assert.equal(shirtName("Kevin De Bruyne"), "De Bruyne");
  assert.equal(shirtName("Rodri"), "Rodri");
  // Every Premier League club has a colour; white primaries fall back to the alternate.
  const reg = JSON.parse(readFileSync("src/lib/soccer-portraits.json", "utf8"));
  for (const id of Object.keys(reg.clubs))
    assert.match(clubColor(id) ?? "", /^#[0-9a-f]{6}$/);
  assert.notEqual(clubColor("367"), "#ffffff");
  assert.equal(clubColor("999999"), null);
  const numbered = Object.values(reg.players)
    .flat()
    .filter((e: any) => /^\d{1,2}$/.test(e[3] ?? ""));
  assert.ok(numbered.length > 300, "most players carry a squad number");
  const clubs = new Map([
    [
      faceKey("Nia Nophoto"),
      [{ id: "502", club: "367", photo: false, jersey: "9" }],
    ],
  ]);
  const game = {
    home: team("367", "TOT"),
    away: team("1", "BBB"),
  } as unknown as SportGame;
  const props = new Map([
    [
      "g",
      {
        scorers: [
          {
            player: "Nia Nophoto",
            implied: 0.4,
            line: null,
            best: { price: 150, book: "X", observedAt: "2026-12-12T00:00:00Z" },
            quotes: [],
          },
        ],
        shots: [],
        combined: [],
        assists: [],
      } as unknown as MatchProps,
    ],
  ]);
  const [card] = soccerCards(
    [{ ...game, id: "g" } as SportGame],
    props,
    1,
    clubs,
  );
  assert.deepEqual(card.club, {
    id: "367",
    abbr: "TOT",
    side: "home",
    color: clubColor("367"),
    number: "9",
  });
});

test("assist quotes stay on the right match and support assist-only players", () => {
  const p = props([row("Pat Photo", 180)]);
  p.assists = [row("Pat Photo", 600, 1.5), row("Pat Photo", 210, 0.5), row("Other", 350, 0.5)];
  const cards = soccerCards([g1], new Map([["g1", p]]), 12, clubs);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].assist?.best.price, 210);
  assert.equal(cards[1].scorer, null);
  assert.equal(cards[1].assist?.player, "Other");
});

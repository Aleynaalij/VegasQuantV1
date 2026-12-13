import test from "node:test";
import assert from "node:assert/strict";
import {
  parseSoccerMatch,
  soccerEventId,
  soccerLeague,
  soccerMatchHref,
} from "../src/lib/soccer-match";

// Synthetic ESPN-shaped summary; clubs and players are invented.
const team = (id: string, name: string, abbreviation: string) => ({
  id,
  displayName: name,
  abbreviation,
  logos: [{ href: `https://example.test/${id}.png` }],
});
const raw = (state: "pre" | "in" | "post") => ({
  header: {
    competitions: [
      {
        date: "2026-12-06T14:00Z",
        status: {
          type: {
            state,
            description: state === "post" ? "Full Time" : "Second Half",
          },
        },
        competitors: [
          {
            homeAway: "home",
            score: "2",
            team: team("1", "Harbor Town", "HAR"),
          },
          {
            homeAway: "away",
            score: "1",
            team: team("2", "Ridge City", "RID"),
          },
        ],
      },
    ],
  },
  gameInfo: { venue: { fullName: "Example Park" } },
  keyEvents: [
    { type: { type: "kickoff" }, clock: { displayValue: "" } },
    {
      type: { type: "goal" },
      clock: { displayValue: "19'" },
      team: { id: "1" },
      participants: [
        { athlete: { displayName: "A. Striker" } },
        { athlete: { displayName: "B. Winger" } },
      ],
    },
    {
      type: { type: "substitution" },
      clock: { displayValue: "30'" },
      team: { id: "2" },
    },
    {
      type: { type: "goal---header" },
      clock: { displayValue: "44'" },
      team: { id: "2" },
      participants: [{ athlete: { displayName: "C. Forward" } }],
    },
    {
      type: { type: "penalty---scored" },
      clock: { displayValue: "90'+2'" },
      team: { id: "1" },
      participants: [{ athlete: { displayName: "A. Striker" } }],
    },
    {
      type: { type: "red-card" },
      clock: { displayValue: "88'" },
      team: { id: "2" },
      participants: [{ athlete: { displayName: "D. Back" } }],
    },
  ],
  boxscore: {
    teams: [
      {
        team: { id: "2" },
        statistics: [
          { label: "SHOTS", displayValue: "9" },
          { label: "Possession", displayValue: "45.1" },
        ],
      },
      {
        team: { id: "1" },
        statistics: [
          { label: "SHOTS", displayValue: "14" },
          { label: "Possession", displayValue: "54.9" },
        ],
      },
    ],
  },
});

test("a final reads the reported score, goals and cards in order, and team stats by club", () => {
  const m = parseSoccerMatch(
    raw("post"),
    "ita.1",
    "401000001",
    "2026-12-06T16:00:00Z",
  )!;
  assert.equal(m.state, "final");
  assert.equal(m.home.name, "Harbor Town");
  assert.deepEqual([m.home.score, m.away.score], [2, 1]);
  assert.deepEqual(
    m.events.map((e) => [e.minute, e.kind, e.side, e.player, e.assist]),
    [
      ["19'", "goal", "home", "A. Striker", "B. Winger"],
      ["44'", "goal", "away", "C. Forward", null],
      ["90'+2'", "penalty", "home", "A. Striker", null],
      ["88'", "red-card", "away", "D. Back", null],
    ],
  );
  assert.deepEqual(m.stats, [
    { label: "Possession %", home: "54.9", away: "45.1" },
    { label: "Shots", home: "14", away: "9" },
  ]);
});

test("an unplayed match shows no score or stats, and a broken summary is null", () => {
  const m = parseSoccerMatch(
    raw("pre"),
    "eng.1",
    "401000002",
    "2026-12-06T10:00:00Z",
  )!;
  assert.equal(m.state, "upcoming");
  assert.equal(m.home.score, null);
  assert.deepEqual(m.stats, []);
  assert.equal(parseSoccerMatch({}, "eng.1", "401000002", "x"), null);
});

test("match links only exist for a known competition and a numeric ESPN event", () => {
  assert.equal(
    soccerMatchHref("esp.1", "401000003"),
    "/soccer/matches/esp.1/401000003",
  );
  assert.equal(soccerMatchHref("esp.1", "esp.1:401"), null);
  assert.equal(soccerLeague("xyz.9"), null);
  assert.equal(soccerEventId("../etc"), null);
});

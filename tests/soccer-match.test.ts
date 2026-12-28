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
  // The club's ESPN team ID survives, so the match page draws the same emblem as the desk.
  assert.deepEqual([m.home.espnId, m.away.espnId], ["1", "2"]);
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

test("head-to-head uses completed exact club IDs across leagues, with historical home-first order", () => {
  const current = "401000002",
    observed = "2026-12-06T10:00:00Z";
  const row = (id: string, date: string) => ({
    id,
    date,
    status: "post",
    timeValid: true,
    statusType: { name: "STATUS_FULL_TIME", state: "post", completed: true },
    competitionName: "2025-26 Example League",
    competitors: [
      { homeAway: "away", team: team("1", "Harbor Town", "HAR"), score: "1" },
      { homeAway: "home", team: team("2", "Ridge City", "RID"), score: "2" },
    ],
  });
  const good = row("401000003", "2026-03-01T14:00Z");
  const old = row("401000004", "2025-11-30T12:00Z");
  const badClub = row("401000005", "2026-04-01T14:00Z");
  badClub.competitors[0].team.id = "3"; // Same name, different ID.
  const unknownScore = row("401000006", "2026-04-01T14:00Z");
  unknownScore.competitors[0].score = "";
  const rows = [
    old,
    good,
    good,
    badClub,
    unknownScore,
    row(current, "2026-03-02T14:00Z"),
    row("401000007", "2026-12-06T12:00Z"), // Ahead of the observation, before kickoff.
    row("401000008", "2026-12-13T12:00Z"),
    { ...row("401000009", "2026-10-01T12:00Z"), timeValid: false },
    {
      ...row("401000010", "2026-10-02T12:00Z"),
      statusType: { ...good.statusType, name: "STATUS_CANCELED" },
    },
    null,
  ];
  for (const league of ["eng.1", "esp.1", "ger.1", "uefa.champions"] as const) {
    const m = parseSoccerMatch(
      {
        ...raw("pre"),
        seasonseries: [
          {
            type: "team-form",
            events: [row("401000011", "2026-09-01T12:00Z")],
          },
          { type: "head-to-head", events: rows },
        ],
      },
      league,
      current,
      observed,
    )!;
    assert.deepEqual(
      m.meetings.map((x) => x.event),
      ["401000003", "401000004"],
    );
    assert.deepEqual(m.meetings[0].home, { name: "Ridge City", score: 2 });
    assert.deepEqual(m.meetings[0].away, { name: "Harbor Town", score: 1 });
    assert.equal(m.meetings[0].competition, "2025-26 Example League");
  }
});

test("absent data is empty and a summary identifying another event is rejected", () => {
  const data = raw("pre");
  assert.deepEqual(
    parseSoccerMatch(
      { ...data, seasonseries: { broken: true } },
      "esp.1",
      "401000002",
      "2026-12-06T10:00Z",
    )!.meetings,
    [],
  );
  assert.equal(
    parseSoccerMatch(
      { ...data, header: { ...data.header, id: "401000003" } },
      "esp.1",
      "401000002",
      "2026-12-06T10:00Z",
    ),
    null,
  );
});

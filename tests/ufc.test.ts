import test from "node:test";
import assert from "node:assert/strict";
import {
  currentUfcCard,
  finishProfile,
  methodOf,
  nextCardDate,
  parseCard,
  withProfile,
} from "../src/lib/ufc-card";
import {
  fightBoard,
  implied,
  marketLabel,
  moneylineFor,
  type FightQuoteRow,
} from "../src/lib/ufc-odds";
import {
  boutFor,
  fightSnapshots,
  mmaKeys,
} from "../supabase/functions/fight-sync/propline-fights";

// Synthetic ESPN-shaped scoreboard: one card, three time slots, a bout per slot plus a co-main.
const fighter = (
  id: string,
  name: string,
  order: number,
  rec: string,
  winner = false,
) => ({
  id,
  order,
  winner,
  athlete: {
    displayName: name,
    shortName: name.replace(/^(\w)\w*/, "$1."),
    flag: {
      href: "https://a.espncdn.com/i/teamlogos/countries/500/usa.png",
      alt: "USA",
    },
  },
  records: [{ type: "total", summary: rec }],
});
const bout = (
  id: string,
  date: string,
  a: unknown,
  b: unknown,
  extra: Record<string, unknown> = {},
) => ({
  id,
  date,
  type: { abbreviation: "Lightweight" },
  format: { regulation: { periods: 3 } },
  status: { type: { state: "pre", shortDetail: "Sat" } },
  competitors: [a, b],
  venue: {
    fullName: "Test Arena",
    address: { city: "Testville", state: "NV" },
  },
  broadcast: "TestTV",
  ...extra,
});
const BOARD = {
  events: [
    {
      id: "900000001",
      name: "UFC 999: Alpha vs. Bravo",
      date: "2030-01-05T22:00Z",
      competitions: [
        bout(
          "800000001",
          "2030-01-05T22:00Z",
          fighter("101", "Early One", 1, "5-1-0"),
          fighter("102", "Early Two", 2, "6-2-0"),
        ),
        bout(
          "800000002",
          "2030-01-06T00:00Z",
          fighter("201", "Prelim One", 1, "8-3-0"),
          fighter("202", "Prelim Two", 2, "9-0-0"),
        ),
        bout(
          "800000003",
          "2030-01-06T02:00Z",
          fighter("301", "Co Main", 1, "10-2-0"),
          fighter("302", "Co Other", 2, "11-4-0"),
        ),
        bout(
          "800000004",
          "2030-01-06T02:00Z",
          fighter("401", "Alpha Fighter", 2, "20-3-0"),
          fighter("402", "Bravo Fighter", 1, "18-5-0"),
          {
            format: { regulation: { periods: 5 } },
          },
        ),
      ],
    },
  ],
  leagues: [
    {
      calendar: [
        { startDate: "2029-12-01T01:00Z", endDate: "2029-12-01T07:59Z" },
        { startDate: "2030-01-06T01:00Z", endDate: "2030-01-06T07:59Z" },
        { startDate: "2030-01-20T01:00Z", endDate: "2030-01-20T07:59Z" },
      ],
    },
  ],
};

test("parseCard: segments by start time, main event first, corners by ESPN order", () => {
  const c = parseCard(BOARD)!;
  assert.equal(c.name, "UFC 999: Alpha vs. Bravo");
  assert.equal(c.city, "Testville, NV");
  assert.deepEqual(
    c.bouts.map((b) => [b.id, b.segment, b.mainEvent, b.rounds]),
    [
      ["800000004", "main", true, 5],
      ["800000003", "main", false, 3],
      ["800000002", "prelims", false, 3],
      ["800000001", "early", false, 3],
    ],
  );
  assert.deepEqual(
    c.bouts[0].fighters.map((f) => f.name),
    ["Bravo Fighter", "Alpha Fighter"],
  );
  assert.equal(
    c.bouts[0].fighters[0].flag,
    "https://a.espncdn.com/i/teamlogos/countries/500/usa.png",
  );
});

test("parseCard: a finished bout names the winner and how it ended", () => {
  const done = structuredClone(BOARD);
  const b = done.events[0].competitions[3] as Record<string, unknown>;
  b.status = {
    type: { state: "post", shortDetail: "Final" },
    period: 2,
    displayClock: "1:27",
  };
  b.details = [{ type: { text: "Unofficial Winner Kotko" } }];
  (b.competitors as { winner: boolean }[])[0].winner = true;
  const c = parseCard(done)!;
  assert.equal(c.bouts[0].winner, "401");
  assert.equal(c.bouts[0].result, "KO/TKO · R2 1:27");
});

test("parseCard rejects bad ids and empty boards", () => {
  assert.equal(parseCard({}), null);
  assert.equal(parseCard({ events: [{ id: "x", competitions: [] }] }), null);
});

test("nextCardDate: the first card that hasn't ended, as ESPN's Eastern day", () => {
  assert.equal(
    nextCardDate(BOARD, Date.parse("2030-01-01T00:00Z")),
    "20260105".replace("2026", "2030"),
  );
  assert.equal(
    nextCardDate(BOARD, Date.parse("2030-01-07T00:00Z")),
    "20300119",
  );
  assert.equal(nextCardDate(BOARD, Date.parse("2031-01-01T00:00Z")), null);
});

const PROFILE = {
  athlete: {
    id: "401",
    nickname: "The Test",
    headshot: {
      href: "https://a.espncdn.com/i/headshots/mma/players/full/401.png",
    },
    displayHeight: `6' 1"`,
    displayReach: `76.5"`,
    stance: { text: "Southpaw" },
    age: 30,
    association: { name: "Test Gym" },
    statsSummary: {
      statistics: [
        { name: "tkos-tkoLosses", displayValue: "9-1" },
        { name: "submissions-submissionLosses", displayValue: "6-0" },
      ],
    },
  },
  events: ["a", "b", "c"],
  eventsMap: {
    a: {
      gameDate: "2029-06-01T00:00:00Z",
      gameResult: "W",
      opponent: { displayName: "Opp A" },
      status: {
        period: 1,
        displayClock: "2:10",
        result: { name: "kotko", displayName: "KO/TKO" },
      },
      shortName: "UFC 990",
    },
    b: {
      gameDate: "2029-10-01T00:00:00Z",
      gameResult: "L",
      opponent: { displayName: "Opp B" },
      status: {
        period: 3,
        displayClock: "5:00",
        result: { name: "decision", displayName: "Decision - Split" },
      },
    },
    c: {
      gameDate: "2029-01-01T00:00:00Z",
      gameResult: "W",
      opponent: { displayName: "Opp C" },
      status: {
        period: 2,
        result: { name: "submission", displayName: "Submission" },
      },
    },
  },
};

test("withProfile: headshot, tape, newest-first history and finish splits", () => {
  const c = parseCard(BOARD)!;
  const f = withProfile(c.bouts[0].fighters[1], PROFILE);
  assert.equal(
    f.headshot,
    "https://a.espncdn.com/i/headshots/mma/players/full/401.png",
  );
  assert.equal(f.reachIn, 76.5);
  assert.equal(f.stance, "Southpaw");
  assert.deepEqual(
    f.history.map((h) => [h.opponent, h.result, h.method]),
    [
      ["Opp B", "L", "dec"],
      ["Opp A", "W", "ko"],
      ["Opp C", "W", "sub"],
    ],
  );
  // 20-3: 9 KO + 6 SUB wins leaves 5 decisions; 1 KO loss + 0 SUB leaves 2 decision losses.
  assert.deepEqual(f.finish, {
    wins: 20,
    losses: 3,
    winBy: { ko: 9, sub: 6, dec: 5, other: 0 },
    lossBy: { ko: 1, sub: 0, dec: 2, other: 0 },
  });
  // Someone else's profile, or a headshot off ESPN's CDN, is ignored.
  assert.equal(withProfile(c.bouts[0].fighters[0], PROFILE).headshot, null);
  const off = structuredClone(PROFILE);
  off.athlete.headshot.href = "https://evil.example/x.png";
  assert.equal(withProfile(c.bouts[0].fighters[1], off).headshot, null);
  assert.equal(finishProfile("bad", PROFILE.athlete.statsSummary), null);
  assert.equal(methodOf("Submission (Rear-Naked Choke)"), "sub");
});

const now = Date.parse("2030-01-05T20:00:00Z");
const at = (min: number) => new Date(now - min * 60000).toISOString();
const q = (
  book: string,
  market: string,
  outcomes: FightQuoteRow["payload"]["outcomes"],
  min = 5,
): FightQuoteRow => ({
  bout_id: "800000004",
  book,
  market,
  observed_at: at(min),
  payload: { outcomes },
});

test("fightBoard: best price per outcome, consensus no-vig and value, Moneyline first", () => {
  const rows = [
    q("DraftKings", "h2h", [
      { name: "Alpha Fighter", price: -200 },
      { name: "Bravo Fighter", price: 170 },
    ]),
    q("FanDuel", "h2h", [
      { name: "Alpha Fighter", price: -180 },
      { name: "Bravo Fighter", price: 150 },
    ]),
    q(
      "FanDuel",
      "h2h",
      [
        { name: "Alpha Fighter", price: -900 },
        { name: "Bravo Fighter", price: 600 },
      ],
      40,
    ), // older snapshot
    q("BetMGM", "method_of_victory", [
      { name: "Alpha Fighter", description: "KO/TKO", price: 120 },
      { name: "Alpha Fighter", description: "Submission", price: 600 },
      { name: "Bravo Fighter", description: "Decision", price: 400 },
    ]),
    q("BetMGM", "totals", [
      { name: "Over", point: 2.5, price: -130 },
      { name: "Under", point: 2.5, price: 100 },
    ]),
    q(
      "Caesars",
      "h2h",
      [
        { name: "Alpha Fighter", price: -150 },
        { name: "Bravo Fighter", price: 130 },
      ],
      500,
    ), // stale
  ];
  const b = fightBoard(rows, "800000004", now);
  assert.deepEqual(
    b.map((m) => m.label),
    ["Moneyline", "Method of victory", "Total rounds"],
  );
  const ml = b[0];
  assert.deepEqual(ml.books, ["DraftKings", "FanDuel"]);
  const alpha = moneylineFor(b, "Alpha Fighter")!;
  assert.deepEqual(alpha.best, { price: -180, books: ["FanDuel"] });
  const bravo = moneylineFor(b, "bravo fighter")!;
  assert.deepEqual(bravo.best, { price: 170, books: ["DraftKings"] });
  assert.ok(alpha.fair! > 0.6 && alpha.fair! < 0.66);
  assert.ok(Math.abs(alpha.fair! + bravo.fair! - 1) < 1e-9);
  // Value is the best price's return at the consensus chance: shopping Alpha still loses to the
  // vig, Bravo's best price sits right at the consensus.
  assert.ok(
    Math.abs(alpha.value! - (alpha.fair! * (1 + 100 / 180) - 1)) < 1e-9,
  );
  assert.ok(alpha.value! < 0);
  assert.ok(Math.abs(bravo.value! - (bravo.fair! * 2.7 - 1)) < 1e-9);
  // Method has three outcomes: no no-vig split, labelled by description.
  assert.equal(b[1].rows.length, 3);
  assert.ok(b[1].rows.every((r) => r.fair === null));
  assert.ok(b[1].rows.some((r) => r.label === "Alpha Fighter · KO/TKO"));
  // One book only: no consensus.
  assert.equal(b[2].rows[0].fair, null);
  assert.equal(fightBoard(rows, "1", now).length, 0);
});

test("marketLabel and implied", () => {
  assert.equal(marketLabel("fight_goes_distance"), "Goes the distance");
  assert.equal(marketLabel("fight_to_end_in_round_1"), "To end in round 1");
  assert.equal(implied(100), 0.5);
  assert.ok(Math.abs(implied(-200) - 2 / 3) < 1e-9);
});

// Synthetic PropLine-shaped events.
const card = parseCard(BOARD)!;
const plEvent = (over: Record<string, unknown> = {}) => ({
  id: "555",
  sport_key: "mma_mixed_martial_arts",
  commence_time: "2030-01-06T02:00:00Z",
  home_team: "Alpha Fighter",
  away_team: "Bravo Fighter",
  live: false,
  is_outright: false,
  bookmakers: [
    {
      key: "draftkings",
      markets: [
        {
          key: "h2h",
          period: null,
          suspended_at: null,
          line_type: "main",
          last_update: at(2),
          outcomes: [
            { name: "Alpha Fighter", price: -200 },
            { name: "Bravo Fighter", price: 170 },
          ],
        },
        {
          key: "method_of_victory",
          last_update: at(2),
          outcomes: [
            { name: "Alpha Fighter", description: "KO/TKO", price: 120 },
            {
              name: "Bravo Fighter",
              description: "Decision",
              price: 400,
              suspended_at: "x",
            },
          ],
        },
        {
          key: "totals",
          period: "1st Round",
          last_update: at(2),
          outcomes: [{ name: "Over", point: 0.5, price: -500 }],
        },
        {
          key: "fight_goes_distance",
          last_update: at(45),
          outcomes: [{ name: "Yes", price: 150 }],
        },
        {
          key: "round_betting",
          suspended_at: "x",
          last_update: at(2),
          outcomes: [{ name: "Alpha Fighter R1", price: 400 }],
        },
      ],
    },
    {
      key: "unknown_book",
      markets: [
        {
          key: "h2h",
          last_update: at(2),
          outcomes: [{ name: "Alpha Fighter", price: -150 }],
        },
      ],
    },
  ],
  ...over,
});

test("fightSnapshots: every fresh full-fight market from known books, nothing guessed", () => {
  const s = fightSnapshots([plEvent()], card, now);
  assert.deepEqual(
    s.map((x) => [x.bout_id, x.book, x.market, x.outcomes.length]),
    [
      ["800000004", "DraftKings", "h2h", 2],
      ["800000004", "DraftKings", "method_of_victory", 1],
    ],
  );
  assert.equal(s[0].event_id, "900000001");
  assert.equal(s[0].starts_at, "2030-01-06T02:00:00.000Z");
  // Live, outright, unknown fighters or a time far from the bout: skipped.
  assert.equal(fightSnapshots([plEvent({ live: true })], card, now).length, 0);
  assert.equal(
    fightSnapshots([plEvent({ home_team: "Someone Else" })], card, now).length,
    0,
  );
  assert.equal(
    fightSnapshots(
      [plEvent({ commence_time: "2030-02-06T02:00:00Z" })],
      card,
      now,
    ).length,
    0,
  );
  // Two PropLine events for the same bout: neither is trusted.
  assert.equal(
    fightSnapshots([plEvent(), plEvent({ id: "556" })], card, now).length,
    0,
  );
  // After the bout starts, nothing is stored.
  assert.equal(
    fightSnapshots([plEvent()], card, Date.parse("2030-01-06T03:00:00Z"))
      .length,
    0,
  );
  assert.throws(() => fightSnapshots({}, card, now));
});

test("boutFor: ESPN ids win over names; accents fold", () => {
  const e = {
    commence_time: "2030-01-06T02:00:00Z",
    home_team_id: "espn.mma:402",
    away_team_id: "espn.mma:401",
    home_team: "x",
    away_team: "y",
  };
  assert.equal(boutFor(e, card)?.id, "800000004");
  const accented = {
    commence_time: "2030-01-06T00:00:00Z",
    home_team: "Prélim One",
    away_team: "Prelim Two",
  };
  assert.equal(boutFor(accented, card)?.id, "800000002");
});

test("mmaKeys: UFC/MMA fight markets only, no futures", () => {
  assert.deepEqual(
    mmaKeys([
      { key: "mma_mixed_martial_arts", title: "MMA", active: true },
      { key: "boxing_boxing", title: "Boxing" },
      { key: "mma_ufc_winner", title: "UFC Futures", has_outrights: true },
      { key: "soccer_epl", title: "EPL" },
      { key: "ufc", title: "UFC" },
    ]),
    ["mma_mixed_martial_arts", "ufc"],
  );
});

test("stalled UFC bouts cannot keep the old event on the desk", () => {
  assert.ok(currentUfcCard(BOARD, Date.parse("2030-01-06T00:00Z")));
  assert.equal(currentUfcCard(BOARD, Date.parse("2030-01-08T00:00Z")), null);
  const final = structuredClone(BOARD);
  for (const c of final.events[0].competitions) c.status.type.state = "post";
  const last = Math.max(...final.events[0].competitions.map(c => Date.parse(c.date)));
  assert.ok(currentUfcCard(final, last + 11 * 3600000));
  assert.equal(currentUfcCard(final, last + 12 * 3600000), null);
});

test("summer UFC lookup uses Eastern daylight time around midnight", () => {
  const calendar = [{startDate:"2030-07-07T04:30:00Z",endDate:"2030-07-07T08:00:00Z"}];
  assert.equal(nextCardDate({leagues:[{calendar}]},Date.parse("2030-07-01")), "20300707");
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  decimalOf,
  liveLines,
  LIVE_MAX_AGE,
  type LiveQuoteRow,
} from "../src/lib/live-lines";
import { isScoreSport, parseScoreboard } from "../src/lib/live-scores";
import {
  espnLive,
  liveSnapshots,
  marketsFor,
  ufcLive,
} from "../supabase/functions/live-sync/propline-live";

const NOW = Date.parse("2030-01-05T20:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();

// Synthetic teams and prices only.
const row = (over: Partial<LiveQuoteRow>): LiveQuoteRow => ({
  game_id: "900",
  book: "DraftKings",
  market: "spreads",
  outcomes: [],
  prev_outcomes: null,
  suspended: false,
  observed_at: ago(20000),
  changed_at: ago(600000),
  ...over,
});

test("live lines: consensus spread, best price at it, and a move arrow", () => {
  const rows: LiveQuoteRow[] = [
    row({
      book: "DraftKings",
      outcomes: [
        { side: "away", point: 3.5, price: -110 },
        { side: "home", point: -3.5, price: -110 },
      ],
    }),
    row({
      book: "FanDuel",
      outcomes: [
        { side: "away", point: 3.5, price: -105 },
        { side: "home", point: -3.5, price: -115 },
      ],
      prev_outcomes: [
        { side: "away", point: 3.5, price: -120 },
        { side: "home", point: -3.5, price: -102 },
      ],
      changed_at: ago(30000),
    }),
    // An off-consensus line never wins on price alone.
    row({
      book: "BetMGM",
      outcomes: [
        { side: "away", point: 2.5, price: 120 },
        { side: "home", point: -2.5, price: -140 },
      ],
    }),
  ];
  const b = liveLines(rows, "900", NOW)!;
  assert.equal(b.books, 3);
  assert.deepEqual(
    {
      price: b.spread!.cells.away!.price,
      point: b.spread!.cells.away!.point,
      book: b.spread!.cells.away!.book,
      move: b.spread!.cells.away!.move,
    },
    { price: -105, point: 3.5, book: "FanDuel", move: 1 },
  );
  // Home's best at -3.5 is DraftKings -110 (FanDuel shortened to -115), no move on DraftKings.
  assert.equal(b.spread!.cells.home!.book, "DraftKings");
  assert.equal(b.spread!.cells.home!.move, 0);
  assert.equal(b.total, null);
});

test("live lines: stale quotes drop, old moves fade, suspended markets lock", () => {
  const money = (o: Partial<LiveQuoteRow>) =>
    row({
      market: "h2h",
      outcomes: [
        { side: "away", point: null, price: 150 },
        { side: "home", point: null, price: -180 },
      ],
      prev_outcomes: [
        { side: "away", point: null, price: 130 },
        { side: "home", point: null, price: -160 },
      ],
      ...o,
    });
  assert.equal(
    liveLines([money({ observed_at: ago(LIVE_MAX_AGE + 1000) })], "900", NOW),
    null,
  );
  const faded = liveLines([money({ changed_at: ago(5 * 60000) })], "900", NOW)!;
  assert.equal(faded.money!.cells.away!.move, 0);
  const moved = liveLines([money({ changed_at: ago(10000) })], "900", NOW)!;
  assert.equal(moved.money!.cells.away!.move, 1);
  assert.equal(moved.money!.cells.home!.move, -1);
  const locked = liveLines(
    [row({ market: "totals", suspended: true, outcomes: [] })],
    "900",
    NOW,
  )!;
  assert.equal(locked.total!.suspended, true);
  assert.equal(liveLines([money({})], "other", NOW), null);
  assert.ok(decimalOf(150) > decimalOf(-180));
});

// ESPN-shaped scoreboard: one live soccer match, one scheduled.
const board = {
  events: [
    {
      id: "700",
      date: "2030-01-05T19:00Z",
      status: { type: { state: "in", shortDetail: "61'" } },
      competitions: [
        {
          date: "2030-01-05T19:00Z",
          competitors: [
            {
              homeAway: "home",
              score: "1",
              team: {
                id: "11",
                displayName: "Northbridge & Hove",
                abbreviation: "NBH",
                logo: "https://a.espncdn.com/i/teamlogos/soccer/500/11.png",
              },
            },
            {
              homeAway: "away",
              score: "2",
              team: {
                id: "22",
                displayName: "Eastport City",
                abbreviation: "EPC",
                logo: "https://evil.example.com/x.png",
              },
            },
          ],
        },
      ],
    },
    {
      id: "701",
      date: "2030-01-05T21:30Z",
      status: { type: { state: "pre", shortDetail: "Scheduled" } },
      competitions: [
        {
          competitors: [
            {
              homeAway: "home",
              score: "0",
              team: { id: "33", displayName: "Westvale", abbreviation: "WVL" },
            },
            {
              homeAway: "away",
              score: "0",
              team: { id: "44", displayName: "Southmoor", abbreviation: "SMR" },
            },
          ],
        },
      ],
    },
  ],
};

test("scoreboard: soccer is a board sport; logos only from ESPN's image host", () => {
  assert.equal(isScoreSport("soccer"), true);
  assert.equal(isScoreSport("cricket"), false);
  const games = parseScoreboard(board);
  assert.equal(games[0].detail, "61'");
  assert.equal(
    games[0].home.logo,
    "https://a.espncdn.com/i/teamlogos/soccer/500/11.png",
  );
  assert.equal(games[0].away.logo, null);
  assert.equal(games[1].home.score, null);
});

test("live-sync: only live events tied to one live ESPN game, sides mapped, stale skipped", () => {
  const live = espnLive(board);
  assert.deepEqual(
    live.map((g) => g.id),
    ["700"],
  );
  const fresh = new Date(NOW - 30000).toISOString();
  const event = (over: Record<string, unknown>) => ({
    id: "e1",
    live: true,
    is_outright: false,
    commence_time: "2030-01-05T19:00:00Z",
    home_team: "Northbridge and Hove",
    away_team: "Eastport City",
    home_team_id: "espn.soccer:11",
    away_team_id: "espn.soccer:22",
    bookmakers: [
      {
        key: "fanduel",
        markets: [
          {
            key: "h2h",
            period: null,
            line_type: "main",
            last_update: fresh,
            suspended_at: null,
            outcomes: [
              { name: "Northbridge and Hove", price: 400 },
              { name: "Eastport City", price: -200 },
              { name: "Draw", price: 300 },
            ],
          },
          {
            key: "totals",
            period: null,
            line_type: "main",
            last_update: fresh,
            suspended_at: null,
            outcomes: [
              { name: "Over", point: 3.5, price: -120 },
              { name: "Under", point: 3.5, price: 100 },
            ],
          },
          // First-half line: not the game.
          {
            key: "spreads",
            period: "1h",
            line_type: "main",
            last_update: fresh,
            outcomes: [],
          },
        ],
      },
      {
        key: "draftkings",
        markets: [
          {
            key: "totals",
            period: null,
            line_type: "main",
            last_update: fresh,
            suspended_at: fresh,
            outcomes: [],
          },
        ],
      },
      // Stale, and a book we do not store.
      {
        key: "betmgm",
        markets: [
          {
            key: "h2h",
            period: null,
            line_type: "main",
            last_update: new Date(NOW - 10 * 60000).toISOString(),
            outcomes: [],
          },
        ],
      },
      {
        key: "pinnacle",
        markets: [
          {
            key: "h2h",
            period: null,
            line_type: "main",
            last_update: fresh,
            outcomes: [{ name: "Draw", price: 300 }],
          },
        ],
      },
    ],
    ...over,
  });
  const snaps = liveSnapshots([event({})], live, NOW, "soccer");
  assert.deepEqual(
    snaps.map((s) => [
      s.book,
      s.market,
      s.suspended,
      s.outcomes.map((o) => o.side).join(),
    ]),
    [
      ["FanDuel", "h2h", false, "home,away,draw"],
      ["FanDuel", "totals", false, "over,under"],
      ["DraftKings", "totals", true, ""],
    ],
  );
  assert.equal(snaps[0].game_id, "700");
  // One side suspended without the market flag: the book is stored as suspended, not skipped,
  // so its last open price stops counting.
  const oneSide = liveSnapshots(
    [
      event({
        bookmakers: [
          {
            key: "fanduel",
            markets: [
              {
                key: "totals",
                period: null,
                line_type: "main",
                last_update: fresh,
                suspended_at: null,
                outcomes: [
                  {
                    name: "Over",
                    point: 3.5,
                    price: -120,
                    suspended_at: fresh,
                  },
                  { name: "Under", point: 3.5, price: 100 },
                ],
              },
            ],
          },
        ],
      }),
    ],
    live,
    NOW,
    "soccer",
  );
  assert.deepEqual(
    oneSide.map((s) => [s.book, s.market, s.suspended, s.outcomes.length]),
    [["FanDuel", "totals", true, 0]],
  );
  // Not flagged live, or two events for one game: nothing.
  assert.equal(
    liveSnapshots([event({ live: false })], live, NOW, "soccer").length,
    0,
  );
  assert.equal(
    liveSnapshots([event({}), event({ id: "e2" })], live, NOW, "soccer").length,
    0,
  );
  // Teams that match nothing on ESPN's live list: nothing.
  assert.equal(
    liveSnapshots(
      [event({ home_team: "Elsewhere", home_team_id: null })],
      live,
      NOW,
      "soccer",
    ).length,
    0,
  );
  assert.throws(() => liveSnapshots({}, live, NOW));
});

test("live-sync UFC: bouts in the cage, fighter order as sides, moneyline and rounds total", () => {
  const fresh = new Date(NOW - 20000).toISOString();
  const card = {
    events: [
      {
        id: "900",
        date: "2030-01-05T17:00:00Z",
        competitions: [
          {
            id: "901",
            date: "2030-01-05T19:30:00Z",
            status: { type: { state: "in" } },
            competitors: [
              { id: "52", order: 2, athlete: { displayName: "Rio Castell" } },
              {
                id: "51",
                order: 1,
                athlete: { displayName: "Ana Brightwater" },
              },
            ],
          },
          {
            id: "902",
            date: "2030-01-05T19:00:00Z",
            status: { type: { state: "post" } },
            competitors: [
              { id: "53", order: 1, athlete: { displayName: "Lee Marsh" } },
              { id: "54", order: 2, athlete: { displayName: "Tom Vale" } },
            ],
          },
        ],
      },
    ],
  };
  const live = ufcLive(card);
  assert.deepEqual(
    live.map((g) => [g.id, g.away.name, g.home.name]),
    [["901", "Ana Brightwater", "Rio Castell"]],
  );
  assert.deepEqual(marketsFor("ufc"), ["h2h", "total_rounds"]);
  const market = (key: string, outcomes: unknown[]) => ({
    key,
    period: "fight",
    line_type: "main",
    last_update: fresh,
    suspended_at: null,
    outcomes,
  });
  const snaps = liveSnapshots(
    [
      {
        id: "x",
        live: true,
        // Stamped with the card start, hours before the bout.
        commence_time: "2030-01-05T17:00:00Z",
        home_team: "Rio Castell",
        away_team: "Ana Brightwater",
        bookmakers: [
          {
            key: "draftkings",
            markets: [
              market("h2h", [
                { name: "Ana Brightwater", price: -250 },
                { name: "Rio Castell", price: 190 },
              ]),
              market("total_rounds", [
                { name: "Over", point: 1.5, price: 120 },
                { name: "Under", point: 1.5, price: -150 },
              ]),
              // Not a market we show live.
              market("method_and_round", [{ name: "KO R2", price: 600 }]),
            ],
          },
        ],
      },
    ],
    live,
    NOW,
    "ufc",
  );
  assert.deepEqual(
    snaps.map((s) => [
      s.game_id,
      s.market,
      s.outcomes.map((o) => `${o.side}:${o.price}`).join(),
    ]),
    [
      ["901", "h2h", "away:-250,home:190"],
      ["901", "totals", "over:120,under:-150"],
    ],
  );
});

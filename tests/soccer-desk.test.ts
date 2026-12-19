import { read } from "../supabase/functions/sports-sync/source";
import { propLineSnapshots, readPropLine } from "../supabase/functions/sports-sync/propline";
import { storeEventProps } from "../supabase/functions/sports-sync/event-props";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  dates,
  scoreboardGames,
  soccerContributions,
  normalizeMarkets,
  bookSnapshots,
  scoreboardUrl,
  summaryUrl,
} from "../supabase/functions/sports-sync/normalize";
import {
  DAILY_CAP,
  LINES_CAP,
  linesAllowed,
  linesInterval,
  PROP_CAP,
  PROP_COST,
  PROP_MARKETS as SYNC_PROP_MARKETS,
  propCreditsToday,
  prunePropCache,
  SCHEDULE_DAYS,
  soccerPropRequest,
  soccerPropsDue,
  spendPropCredits,
} from "../supabase/functions/sports-sync/cadence";
import {
  byDay,
  fanduelRows,
  LINES_MAX_AGE,
  matchLines,
  matchProps,
  matchState,
  PROP_MARKETS,
  PROPS_MAX_AGE,
  propsEta,
  soccerDesk,
} from "../src/lib/soccer-desk";
import type { QuoteRow } from "../src/lib/best-price";
import type { SportGame, SportMarket } from "../src/lib/sport-contract";

const now = Date.parse("2026-12-12T12:00:00Z");
const source = {
  url: "https://example.invalid/fixture",
  sha256: "0".repeat(64),
  retrieved_at: new Date(now - 60000).toISOString(),
};
const game = {
  id: "g1",
  sport: "soccer",
  provider_id: "901",
  slug: "awy-hom-901",
  away: {
    id: "soccer:espn:1",
    provider_id: "1",
    name: "Brighton & Hove Albion",
    short_name: "Brighton",
    abbreviation: "BHA",
  },
  home: {
    id: "soccer:espn:2",
    provider_id: "2",
    name: "Home United",
    short_name: "Home",
    abbreviation: "HOM",
  },
  start_time: new Date(now + 3 * 3600000).toISOString(),
  start_time_tbd: false,
  season: 2026,
  season_type: 14308,
  venue: null,
  neutral_site: null,
  status: "STATUS_SCHEDULED",
  completed: false,
  away_score: null,
  home_score: null,
  source,
  updated_at: source.retrieved_at,
} as SportGame;

const event = (markets: unknown[]) => ({
  sport_key: "soccer_epl",
  id: "ev1",
  home_team: "Home United",
  away_team: "Brighton and Hove Albion",
  commence_time: game.start_time,
  bookmakers: [{ key: "fanduel", last_update: source.retrieved_at, markets }],
});
const result = {
  key: "h2h",
  outcomes: [
    { name: "Home United", price: 120 },
    { name: "Draw", price: 240 },
    { name: "Brighton and Hove Albion", price: 210 },
  ],
};
const goals = {
  key: "totals",
  outcomes: [
    { name: "Over", point: 2.5, price: -120 },
    { name: "Under", point: 2.5, price: 100 },
    { name: "Over", point: 2.25, price: -150 },
    { name: "Under", point: 2.25, price: 120 },
  ],
};

test("ESPN Premier League fixtures keep their league season type", () => {
  assert.match(
    scoreboardUrl("soccer", "20261212"),
    /soccer\/eng\.1\/scoreboard/,
  );
  const body = {
    events: [
      {
        id: "401879206",
        season: { type: 14308, year: 2026 },
        competitions: [
          {
            date: game.start_time,
            timeValid: true,
            competitors: [
              {
                homeAway: "home",
                score: "0",
                team: { id: "370", displayName: "Fulham", abbreviation: "FUL" },
              },
              {
                homeAway: "away",
                score: "0",
                team: {
                  id: "337",
                  displayName: "Brentford",
                  abbreviation: "BRE",
                },
              },
            ],
            status: { type: { state: "pre", name: "STATUS_SCHEDULED" } },
          },
        ],
      },
    ],
  };
  const [row] = scoreboardGames(body, "soccer", source);
  assert.equal(row.home.id, "soccer:espn:370");
  assert.equal(row.home_score, null, "a pre-match 0 is not a score");
  assert.equal(row.slug, "bre-ful-401879206");
  // NHL still requires regular or post season.
  assert.equal(scoreboardGames(body, "nhl", source).length, 0);
});

test("Soccer takes FanDuel's three-way result and half-goal totals, never quarter lines", () => {
  const rows = normalizeMarkets(
    [event([result, goals])],
    "soccer",
    [game],
    source,
    now,
  );
  assert.deepEqual(
    rows.map((r) => [r.market, r.side ?? r.direction, r.line, r.selection]),
    [
      ["h2h", "home", null, "Home United"],
      ["h2h", "draw", null, "Draw"],
      ["h2h", "away", null, "Brighton & Hove Albion"],
      ["totals", "Over", 2.5, "Over"],
      ["totals", "Under", 2.5, "Under"],
    ],
  );
  assert.ok(rows.every((r) => r.settlement === "regulation_90"));
  assert.match(rows[0].settlement_note, /90 minutes/);
  // A two-way soccer result (no draw) is not the three-way market.
  const twoWay = {
    ...result,
    outcomes: result.outcomes.filter((o) => o.name !== "Draw"),
  };
  assert.equal(
    normalizeMarkets([event([twoWay])], "soccer", [game], source, now).length,
    0,
  );
  // Hockey still refuses a draw.
  assert.equal(
    normalizeMarkets(
      [{ ...event([result]), sport_key: "icehockey_nhl" }],
      "nhl",
      [{ ...game, sport: "nhl" } as SportGame],
      source,
      now,
    ).length,
    0,
  );
  // Other books keep the draw side.
  const snaps = bookSnapshots(
    [
      {
        ...event([result]),
        bookmakers: [
          {
            key: "draftkings",
            last_update: source.retrieved_at,
            markets: [result],
          },
        ],
      },
    ],
    "soccer",
    [game],
    source,
    now,
    ["h2h", "totals"],
  );
  const dk = snaps.find((s) => s.book === "DraftKings" && s.market === "h2h");
  assert.deepEqual(
    dk?.outcomes.map((o) => o.name),
    ["home", "draw", "away"],
  );
});

test("Idle soccer days wait longer between refreshes", () => {
  const base = {
    now,
    games: [],
    priced: new Set<string>(),
    cap: 20,
    reserved: 0,
  };
  assert.equal(linesInterval({ ...base, idle: 8 * 3600000 }), 8 * 3600000);
  assert.equal(linesInterval(base), 3 * 3600000);
});

const m = (over: Partial<SportMarket>): SportMarket =>
  ({
    id: Math.random().toString(36),
    game_id: "g1",
    sport: "soccer",
    book: "FanDuel",
    period: "full_game",
    player: null,
    athlete_id: null,
    direction: null,
    line: null,
    observed_at: new Date(now - 5 * 60000).toISOString(),
    expires_at: new Date(now + 25 * 60000).toISOString(),
    settlement: "regulation_90",
    settlement_note: "",
    source,
    market: "h2h",
    side: null,
    selection: "",
    odds: 100,
    ...over,
  }) as SportMarket;
const trio = [
  m({ side: "home", odds: 120 }),
  m({ side: "draw", odds: 240 }),
  m({ side: "away", odds: 210 }),
];

const HOUR = 3600000;
const lineRow = (
  book: string,
  market: "h2h" | "totals",
  outcomes: { name: string; price: number; point?: number }[],
  at = now - 5 * 60000,
): QuoteRow => ({
  game_id: "g1",
  observed_at: new Date(at).toISOString(),
  payload: { book, market, outcomes },
});
const h2h = (book: string, home: number, draw: number, away: number, at?: number) =>
  lineRow(book, "h2h", [
    { name: "home", price: home },
    { name: "draw", price: draw },
    { name: "away", price: away },
  ], at);
const ou = (book: string, point: number, over: number, under: number, at?: number) =>
  lineRow(book, "totals", [
    { name: "Over", point, price: over },
    { name: "Under", point, price: under },
  ], at);

test("FanDuel's match snapshot competes as one more book", () => {
  const rows = fanduelRows(trio);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].payload?.outcomes?.map((o) => o.name), ["home", "draw", "away"]);
  const { result } = matchLines(rows, "g1", now);
  assert.equal(result?.home.book, "FanDuel");
  assert.equal(result?.home.price, 120);
  // Other books' rows in sports_markets, or other settlements, never count.
  assert.equal(fanduelRows(trio.map((r) => ({ ...r, settlement: "extra_time" as never }))).length, 0);
});

test("The match result is the best price per outcome across books, with a consensus no-vig chance", () => {
  const rows = [h2h("DraftKings", 215, 250, 125), h2h("BetMGM", 195, 270, 115), ...fanduelRows(trio)];
  const r = matchLines(rows, "g1", now).result!;
  assert.deepEqual([r.home.book, r.home.price], ["DraftKings", 215]);
  assert.deepEqual([r.draw.book, r.draw.price], ["BetMGM", 270]);
  assert.deepEqual([r.away.book, r.away.price], ["FanDuel", 210]);
  assert.equal(r.books, 3);
  assert.ok(Math.abs(r.fair.home + r.fair.draw + r.fair.away - 1) < 1e-9);
  // The oldest of the three prices shown is the time on screen.
  const old = matchLines([h2h("DraftKings", 300, 200, 100, now - 6 * HOUR), h2h("BetMGM", 195, 270, 115)], "g1", now).result!;
  assert.equal(old.observedAt, new Date(now - 6 * HOUR).toISOString());
  // Only a book's newest snapshot counts, and quotes past LINES_MAX_AGE are gone.
  assert.equal(matchLines([h2h("BetMGM", 500, 270, 115, now - 2 * HOUR), h2h("BetMGM", 195, 270, 115)], "g1", now).result!.home.price, 195);
  assert.equal(matchLines([h2h("BetMGM", 195, 270, 115, now - LINES_MAX_AGE - 1)], "g1", now).result, null);
  // A side nobody quotes: no result. Another game's rows never count.
  assert.equal(matchLines([lineRow("BetMGM", "h2h", [{ name: "home", price: 195 }, { name: "away", price: 115 }])], "g1", now).result, null);
  assert.equal(matchLines([h2h("BetMGM", 195, 270, 115)], "g2", now).result, null);
});

test("The goals line is the half-goal line most books quote both ways", () => {
  const rows = [
    ou("DraftKings", 2.5, -135, 105),
    ou("BetMGM", 2.5, -140, 100),
    ou("Caesars", 2.5, -130, 110),
    ou("Caesars", 3.5, 160, -210),
    ou("BetRivers", 2.25, -105, -115),
  ];
  const t = matchLines(rows, "g1", now).total!;
  assert.equal(t.line, 2.5);
  assert.deepEqual([t.over.book, t.over.price], ["Caesars", -130]);
  assert.deepEqual([t.under.book, t.under.price], ["Caesars", 110]);
  assert.equal(t.books, 3);
  // Quarter and whole lines never show; one side alone is no line.
  assert.equal(matchLines([ou("BetRivers", 2.25, -105, -115), ou("BetMGM", 3, -105, -115)], "g1", now).total, null);
  assert.equal(matchLines([lineRow("BetMGM", "totals", [{ name: "Over", point: 2.5, price: -110 }])], "g1", now).total, null);
  // Same book count: the balanced pair wins.
  assert.equal(matchLines([ou("Caesars", 1.5, -300, 220), ou("BetMGM", 2.5, -110, -110)], "g1", now).total!.line, 2.5);
});

test("The desk lists every match, prices only for members before kickoff", () => {
  const page = {
    sport: "soccer" as const,
    access: true,
    games: [game],
    markets: trio,
  };
  const [row] = soccerDesk(page, now);
  assert.equal(row.state, "upcoming");
  assert.ok(row.result);
  assert.equal(soccerDesk({ ...page, access: false }, now)[0].result, null);
  assert.equal(soccerDesk({ ...page, sport: "nhl" as never }, now).length, 0);
  // Other books or non-90-minute settlement never reach the desk.
  assert.equal(
    soccerDesk(
      {
        ...page,
        markets: trio.map((r) => ({ ...r, book: "DraftKings" as never })),
      },
      now,
    )[0].result,
    null,
  );
  const started = soccerDesk(
    {
      ...page,
      games: [{ ...game, start_time: new Date(now - 60000).toISOString() }],
    },
    now,
  )[0];
  assert.equal(started.state, "pending");
  assert.equal(started.result, null);
  assert.equal(matchState({ ...game, completed: true }, now), "final");
  assert.equal(matchState({ ...game, status: "STATUS_POSTPONED" }, now), "off");
  assert.equal(byDay(soccerDesk(page, now)).length, 1);
});

test("only a confirmed future schedule can show offers, and only a provider live status means in play", () => {
  for (const [status, state] of [
    ["STATUS_DELAYED", "delayed"],
    ["STATUS_IN_PROGRESS", "live"],
    ["STATUS_HALFTIME", "live"],
    ["STATUS_FINAL", "final"],
    ["STATUS_FULL_TIME", "final"],
    ["STATUS_POSTPONED", "off"],
    ["STATUS_CANCELLED", "off"],
    ["STATUS_UNKNOWN", "pending"],
  ]) {
    for (const delta of [-60000, 60000]) {
      const fixture = { ...game, status, start_time: new Date(now + delta).toISOString() };
      const [row] = soccerDesk({ sport: "soccer", access: true, games: [fixture], markets: trio }, now);
      assert.equal(row.state, state, status);
      assert.equal(row.result, null);
      assert.equal(row.total, null);
    }
  }
  assert.equal(matchState(game, Date.parse(game.start_time)), "pending");
  assert.equal(matchState({ ...game, completed: true, status: "STATUS_IN_PROGRESS" }, now), "final");
});

test("The soccer page is linked from the lobby and reads sports_home plus prop quotes", () => {
  const desk = readFileSync("src/components/sport/soccer-desk.tsx", "utf8");
  const feed = readFileSync("src/lib/use-soccer-feed.ts", "utf8");
  assert.match(desk, /useSoccerFeed\(\)/);
  assert.match(feed, /rpc\("sports_home", \{\s*p_sport: "soccer"/);
  assert.match(desk, /not Vegas Quant picks/);
  assert.match(
    readFileSync("src/components/vq-lobby.tsx", "utf8"),
    /href="\/soccer"/,
  );
  // The signed-in Home's sport row carries a Soccer tile beside the four main sports.
  const home = readFileSync("src/components/home3/home3.tsx", "utf8");
  const chips = home.slice(
    home.indexOf("function SportChips"),
    home.indexOf("function ReplayRail"),
  );
  assert.match(
    chips,
    /href="\/soccer" className="h3-sport" data-sport="soccer"/,
  );
  assert.match(chips, /<SportIcon sport="soccer" \/>/);
});

test("Soccer research queries the Dealer by sport and labels the general Zone link accurately", () => {
  const research = readFileSync("src/components/sport/desk-research.tsx", "utf8");
  assert.match(research, /<HomeDealer sport=\{sport\}/);
  assert.match(research, /sport === "soccer" \? "\/community"/);
  assert.match(research, /sport === "soccer" \? "All sports"/);
});

test("Fixtures are collected as far ahead as the desk shows", () => {
  const desk = readFileSync("src/lib/use-soccer-feed.ts", "utf8");
  const shown = Number(/p_days: (\d+)/.exec(desk)![1]);
  assert.equal(SCHEDULE_DAYS.soccer, shown);
  // Yesterday through the last shown day, in New York dates.
  assert.equal(dates(now, 1, SCHEDULE_DAYS.soccer).length, shown + 2);
  assert.match(
    readFileSync("supabase/functions/sports-sync/index.ts", "utf8"),
    /dates\(now, 1, SCHEDULE_DAYS\[sport\] \?\? 7\)/,
  );
});

// ---- Player props (Mike, Dec 8) ----

const H = 3600000;
const scorer = {
  key: "player_goal_scorer_anytime",
  outcomes: [
    { name: "Yes", description: "Striker One", price: 150 },
    { name: "Yes", description: "Winger Two", price: 320 },
    { name: "No", description: "Striker One", price: -200 },
  ],
};
const shotsOnTarget = {
  key: "player_shots_on_target",
  outcomes: [
    { name: "Over", description: "Striker One", point: 0.5, price: -180 },
    { name: "Over", description: "Striker One", point: 1.5, price: 210 },
    { name: "Over", description: "Winger Two", point: 1.25, price: 400 },
  ],
};
const booksEvent = (books: { key: string; markets: unknown[] }[]) => ({
  ...event([]),
  bookmakers: books.map((b) => ({ ...b, last_update: source.retrieved_at })),
});

test("Soccer player props go to the other books' quotes, with Yes scorers and half-line shots only", () => {
  const data = [
    booksEvent([
      { key: "fanatics", markets: [scorer] },
      { key: "betrivers", markets: [scorer, shotsOnTarget] },
    ]),
  ];
  const snaps = bookSnapshots(data, "soccer", [game], source, now, SYNC_PROP_MARKETS.soccer.split(","));
  const fan = snaps.find((x) => x.book === "Fanatics" && x.market === "player_goal_scorer_anytime");
  assert.deepEqual(fan?.outcomes, [
    { name: "Yes", description: "Striker One", price: 150 },
    { name: "Yes", description: "Winger Two", price: 320 },
  ]);
  const br = snaps.find((x) => x.book === "BetRivers" && x.market === "player_shots_on_target");
  assert.deepEqual(
    br?.outcomes.map((o) => [o.description, o.point]),
    [["Striker One", 0.5], ["Striker One", 1.5]],
    "quarter lines are dropped",
  );
  // A book that posts nothing still sends an empty snapshot, so a withdrawn price never lingers.
  assert.deepEqual(
    snaps.find((x) => x.book === "BetMGM" && x.market === "player_shots_on_target")?.outcomes,
    [],
  );
  // FanDuel quotes for soccer props would normalize with soccer settlement, never hockey's.
  const fd = normalizeMarkets([booksEvent([{ key: "fanduel", markets: [scorer] }])], "soccer", [game], source, now);
  assert.ok(fd.length && fd.every((r) => r.settlement === "regulation_90"));
  assert.match(fd[0].settlement_note, /own goals/);
});

test("Soccer props are pulled inside 24 hours and again inside the last 3", () => {
  const ko = now + 30 * H;
  assert.equal(soccerPropsDue(ko, ko - 25 * H, null), false, "too early");
  assert.equal(soccerPropsDue(ko, ko - 23 * H, null), true, "first pull");
  assert.equal(soccerPropsDue(ko, ko - 10 * H, ko - 23 * H), false, "one pull until the last 3 hours");
  assert.equal(soccerPropsDue(ko, ko - 2.5 * H, ko - 23 * H), true, "team-news pull");
  assert.equal(soccerPropsDue(ko, ko - 1 * H, ko - 2.5 * H), false, "only once inside 3 hours");
  assert.equal(soccerPropsDue(ko, ko - 1 * H, null), true, "a match first seen late is still pulled");
  assert.equal(soccerPropsDue(ko, ko + 1, null), false, "never after kickoff");
});

test("Soccer's 200 credits split 40 lines and 160 props, with the props ledger resetting each ET day", () => {
  assert.equal(LINES_CAP.soccer + PROP_CAP.soccer, DAILY_CAP.soccer);
  assert.equal(PROP_COST.soccer, SYNC_PROP_MARKETS.soccer.split(",").length, "one credit per market");
  assert.ok(PROP_COST.soccer <= 3, "sports_reserve_credits refuses more than 3 per call");
  // Ten matches, two pulls each, fit the props budget over two ET days (24 h pull, then 3 h pull).
  assert.ok(10 * PROP_COST.soccer <= PROP_CAP.soccer);
  const cache: Record<string, unknown> = { old: new Date(now - 5 * 24 * H).toISOString(), fresh: new Date(now - H).toISOString() };
  spendPropCredits(cache, now, 2);
  spendPropCredits(cache, now, 2);
  assert.equal(propCreditsToday(cache, now), 4);
  assert.equal(propCreditsToday(cache, now + 24 * H), 0, "a new ET day starts at zero");
  prunePropCache(cache, now);
  assert.deepEqual(Object.keys(cache).sort(), ["_credits", "fresh"]);
  // Lines pace against their own 40, not what props spent.
  const src = readFileSync("supabase/functions/sports-sync/index.ts", "utf8");
  assert.match(src, /cap: LINES_CAP\[sport\] \?\? DAILY_CAP\[sport\]/);
  assert.match(src, /reservedToday\(settings, now\) - propSpent/);
  // Lines stop at their share; pacing alone would only slow them (Codex, PR #370).
  assert.equal(linesAllowed("soccer", 38, 2), true);
  assert.equal(linesAllowed("soccer", 39, 2), false);
  assert.equal(linesAllowed("nhl", 118, 2), true, "NHL lines stop at their 120 of 600");
  assert.equal(linesAllowed("nhl", 119, 2), false);
  assert.equal(linesAllowed("ncaab", 48, 3) && linesAllowed("ncaab", 290, 3), true, "no split for college: the daily cap applies");
  assert.match(src, /linesAllowed\(sport, linesReserved, COST\[sport\]\) &&/);
  // The props ledger is saved with the reservation, before the paid request can fail.
  const spend = src.indexOf("spendPropCredits(cache, now, cost);");
  const save = src.indexOf('p: { prop_fetched: cache }', spend);
  const call = src.indexOf("/events/${e.id}/odds", spend);
  assert.ok(spend > 0 && save > spend && save < call, "ledger saved before the paid call");
  // Soccer props never enter sports_markets (FanDuel-only, graded); they live in book quotes.
  assert.match(src, /await storeEventProps\(\s*sport,/);
});

test("Migration allows the two soccer prop markets in book quotes and turns soccer props on", () => {
  const sql = readFileSync("supabase/migrations/20261208140000_soccer_player_props.sql", "utf8");
  assert.match(sql, /sports_book_quotes_market_check[\s\S]*'player_shots_on_target'/);
  assert.match(sql, /v_sport='soccer' and coalesce\(m,''\) not in \('h2h','totals','player_goal_scorer_anytime','player_shots_on_target'\)/);
  assert.match(sql, /props_enabled = true, max_prop_events = 10 where sport = 'soccer'/);
  assert.doesNotMatch(sql, /private\.ingest_sports\(jsonb\)/, "sports_markets stays match markets only");
  assert.deepEqual([...PROP_MARKETS], [...soccerPropRequest(true, 3, 1).markets.split(","), "goal_or_assist"]);
});

const quoteRow = (
  book: string,
  market: string,
  outcomes: NonNullable<QuoteRow["payload"]>["outcomes"],
  observed: number,
  gameId = "g1",
): QuoteRow => ({
  game_id: gameId,
  observed_at: new Date(observed).toISOString(),
  payload: { book, market, outcomes },
});

test("Props show each player's best price across books, favourites first", () => {
  const rows: QuoteRow[] = [
    quoteRow("BetMGM", "player_goal_scorer_anytime", [
      { name: "yes", description: "Striker One", price: 140 },
      { name: "yes", description: "Winger Two", price: 300 },
    ], now - 2 * H),
    quoteRow("Fanatics", "player_goal_scorer_anytime", [
      { name: "yes", description: "Striker One", price: 165 },
      { name: "yes", description: "Wíngër Two", price: 280 },
    ], now - 2 * H),
    // An older Fanatics snapshot never revives a price the book has since moved.
    quoteRow("Fanatics", "player_goal_scorer_anytime", [
      { name: "yes", description: "Striker One", price: 400 },
    ], now - 6 * H),
    quoteRow("BetRivers", "player_shots_on_target", [
      { name: "Over", description: "Striker One", point: 0.5, price: -180 },
      { name: "Over", description: "Striker One", point: 1.5, price: 210 },
      { name: "Under", description: "Striker One", point: 0.5, price: 130 },
    ], now - 2 * H),
    // Too old, and another match: both left out.
    quoteRow("Caesars", "player_goal_scorer_anytime", [
      { name: "yes", description: "Striker One", price: 900 },
    ], now - PROPS_MAX_AGE - 1),
    quoteRow("Caesars", "player_goal_scorer_anytime", [
      { name: "yes", description: "Striker One", price: 900 },
    ], now - H, "g2"),
  ];
  const p = matchProps(rows, "g1", now);
  assert.deepEqual(
    p.scorers.map((r) => [r.player, r.best.book, r.best.price, r.quotes.length]),
    [
      ["Striker One", "Fanatics", 165, 2],
      ["Winger Two", "BetMGM", 300, 2],
    ],
  );
  assert.deepEqual(
    p.shots.map((r) => [r.player, r.line, r.best.price]),
    [["Striker One", 0.5, -180], ["Striker One", 1.5, 210]],
    "Over lines only, most likely first",
  );
  assert.equal(p.scorers[0].best.observedAt, new Date(now - 2 * H).toISOString());
  assert.deepEqual(matchProps([], "g1", now), { scorers: [], shots: [], assists: [], combined: [] });
});

test("selected prop keeps its own observation time even with a newer losing book and a newer shots market", () => {
  const scorer = { name: "Yes", description: "Striker", price: 160 };
  const rows = [
    quoteRow("BetMGM", "player_goal_scorer_anytime", [scorer], now - 8 * H),
    quoteRow("DraftKings", "player_goal_scorer_anytime", [{ ...scorer, price: 130 }], now - H),
    quoteRow("BetRivers", "player_shots_on_target", [
      { name: "Over", description: "Winger", point: 0.5, price: -120 },
    ], now - 60000),
    quoteRow("Fanatics", "player_goal_scorer_anytime", [{ ...scorer, price: 300 }], now + 1),
  ];
  const props = matchProps(rows, "g1", now);
  assert.equal(props.scorers[0].best.book, "BetMGM");
  assert.equal(props.scorers[0].best.observedAt, new Date(now - 8 * H).toISOString());
  assert.equal(props.shots[0].best.observedAt, new Date(now - 60000).toISOString());
  assert.equal(matchProps([...rows, quoteRow("BetMGM", "player_goal_scorer_anytime", [], now)], "g1", now).scorers[0].best.book, "DraftKings");
});

test("The desk reads prop quotes for members' upcoming matches only, and labels them as book prices", () => {
  const desk = readFileSync("src/components/sport/soccer-desk.tsx", "utf8");
  const feed = readFileSync("src/lib/use-soccer-feed.ts", "utf8");
  assert.match(feed, /\.from\("sports_book_quotes"\)/);
  assert.match(feed, /data\.access\s*\?\s*data\.games/);
  assert.match(feed, /read\(PROP_MARKETS, ids, PROPS_MAX_AGE\)/);
  assert.match(feed, /read\(LINE_MARKETS, ids, LINES_MAX_AGE\)/);
  // Prices render for members only; everyone else gets the price-free preview.
  assert.match(desk, /access && \(props.scorers.length \|\| props.shots.length \|\| props.assists.length \|\| props.combined.length\)/);
  assert.match(desk, /dateTime=\{r.best.observedAt\}/);
  assert.match(desk, /function PropsPreview\(\{ start, now, member \}: \{ start: string; now: number; member: boolean \}\)/);
  assert.match(desk, /not Vegas Quant picks/);
});

test("props preview: due 24 hours before kickoff, matching the feed's first pull", () => {
  const start = "2026-12-13T15:00:00Z";
  // Saturday noon: Sunday's 15:00 match is still more than 24h out.
  assert.deepEqual(propsEta(start, now), { state: "scheduled", at: Date.parse("2026-12-12T15:00:00Z") });
  assert.equal(propsEta(start, Date.parse("2026-12-12T15:00:00Z")).state, "due");
  // The feed's first pull opens at the same moment.
  assert.equal(soccerPropsDue(Date.parse(start), Date.parse("2026-12-12T14:59:00Z"), null), false);
  assert.equal(soccerPropsDue(Date.parse(start), Date.parse("2026-12-12T15:01:00Z"), null), true);
});

test("event prop writes route Soccer to book quotes and NHL through its snapshot first", async () => {
  const writes: string[] = [];
  const snapshot = async () => { writes.push("nhl snapshot"); };
  const books = async () => { writes.push("book quotes"); };
  await storeEventProps("soccer", snapshot, books);
  assert.deepEqual(writes.splice(0), ["book quotes"]);
  await storeEventProps("nhl", snapshot, books);
  assert.deepEqual(writes.splice(0), ["nhl snapshot", "book quotes"]);
  await assert.rejects(storeEventProps("nhl", async () => { throw Error("snapshot failed"); }, books), /snapshot failed/);
  assert.deepEqual(writes, []);
});

test("assist quotes use spare credits, exact half lines, market timestamps and withdrawals", () => {
  assert.equal(soccerPropRequest(false, 20, 1).cost, 2);
  assert.equal(soccerPropRequest(true, 20, 10).cost, 2);
  assert.equal(soccerPropRequest(true, 2, 1).cost, 2);
  const request = soccerPropRequest(true, 3, 1);
  assert.equal(request.cost, 3);
  const key = "player_assists";
  const outcome = { name: "Over", description: "Test Player", point: 0.5, price: 215 };
  const snapshots = (markets: unknown[]) => bookSnapshots(
    booksEvent([{ key: "betrivers", markets }]), "soccer", [game], source, now, request.markets.split(",")
  ).find(s => s.market === key && s.book === "BetRivers")!;
  const market = { key, outcomes: [outcome, { ...outcome, point: 1 }] };
  assert.deepEqual(snapshots([market]).outcomes, []);
  const snap = snapshots([{ ...market, last_update: source.retrieved_at }]);
  assert.equal(snap.outcomes.length, 1);
  const rows = [quoteRow(snap.book, key, snap.outcomes, now - H),
    quoteRow("Caesars", key, [{ ...outcome, price: 195 }], now - H)];
  const result = matchProps(rows, game.id, now);
  assert.equal(result.assists[0].best.price, 215);
  assert.equal(result.assists[0].line, 0.5);
  assert.equal(result.scorers.length, 0);
  assert.equal(result.shots.length, 0);
  rows.push(quoteRow(snap.book, key, snapshots([]).outcomes, now));
  assert.equal(matchProps(rows, game.id, now).assists[0].best.book, "Caesars");
});

test("goal contributions match event, team and score; no implicit zero or duplicate credit", () => {
  const live = { ...game, status: "STATUS_IN_PROGRESS", home_score: 2, away_score: 0 };
  const teams = [
    { homeAway: "home", team: { id: "2" }, score: "2" },
    { homeAway: "away", team: { id: "1" }, score: "0" },
  ];
  const player = { athlete: { id: "3", displayName: "Test Player" },
    stats: [{ name: "totalGoals", displayValue: "1" }, { name: "goalAssists", displayValue: "1" }] };
  const data = {
    header: { id: "901", competitions: [{ competitors: teams }] },
    rosters: teams.map(t => ({ ...t, roster: t.homeAway === "home" ? [player] : [] })),
  };
  const read = () => soccerContributions(data, live, { ...source, body: "private" } as typeof source);
  assert.deepEqual(read()?.players, [{ id: "3", name: "Test Player", side: "home", goals: 1, assists: 1 }]);
  assert.ok(!("body" in read()!.source));
  player.stats.pop();
  assert.equal(read()?.players[0].assists, null);
  data.header.id = "902";
  assert.equal(read(), undefined);
  data.header.id = "901";
  teams[0].score = "1";
  assert.equal(read(), undefined);
  teams[0].score = "2";
  teams[0].team.id = "1";
  assert.equal(read(), undefined);
  teams[0].team.id = "2";
  data.rosters[0].roster.push(player);
  assert.equal(read(), undefined);
  data.rosters[0].roster.pop();
  player.stats[0].displayValue = "3";
  assert.equal(read(), undefined);
});

test("PropLine bulk read uses server header only and never echoes failed responses", async () => {
  const mock: typeof fetch = async (url, init) => {
    assert.equal(String(url), "https://api.prop-line.com/v1/sports/soccer_epl/odds?markets=goal_or_assist&bookmakers=fanduel,fanatics");
    assert.equal(new Headers(init?.headers).get("X-API-Key"), "synthetic");
    assert.equal(init?.redirect, "error");
    return Response.json([]);
  };
  assert.deepEqual(await readPropLine("synthetic", mock), []);
  await assert.rejects(readPropLine("", mock), /missing/);
  await assert.rejects(readPropLine("synthetic", async () => { throw Error("synthetic"); }),
    { message: "PropLine request failed" });
  // A refused request reports only its numeric status, never the body.
  await assert.rejects(readPropLine("synthetic", async () => new Response("secret body", { status: 429 })),
    { message: "PropLine request failed (HTTP 429)" });
});

test("direct Score or Assist is distinct, price-checked, fresh, and removed on withdrawal", () => {
  const seen = new Date(now - 60000).toISOString();
  const player = { name: "Sample Player", description: "", price: 180, point: null, side: null, last_seen_at: seen };
  const market = { key: "goal_or_assist", period: null, suspended_at: null, line_type: "main",
    last_update: seen, outcomes: [player] };
  const event = { id: "777", sport_key: "soccer_epl", live: false, is_outright: false,
    home_team_id: "espn.soccer:2", away_team_id: "espn.soccer:1", commence_time: game.start_time,
    bookmakers: [{ key: "fanduel", markets: [market] }, { key: "fanatics", markets: [
      { ...market, outcomes: [{ ...player, price: 155 }] }] }] };
  const snapshots = (data: unknown, t = now) => propLineSnapshots(data, [game], t)
    .map(s => ({ game_id: s.game_id, observed_at: s.observed_at, payload: s }));
  const labelled = (description: unknown, key = "fanduel") => snapshots([{
    ...event, bookmakers: [{key, markets: [{...market, outcomes: [{...player, description}]}]}],
  }]).flatMap(s => s.payload.outcomes);
  assert.equal(labelled(player.name)[0].description, player.name);
  assert.equal(labelled(player.name, "fanatics").length, 0);
  for (const label of [game.home.name, "To Score or Assist", "First half", "No", "Other player", "2+ goals", null, 1]) {
    assert.equal(labelled(label).length, 0);
  }
  const rows = snapshots([event]);
  const result = matchProps(rows, game.id, now);
  assert.deepEqual(result.combined[0].best, { book: "FanDuel", price: 180, observedAt: seen });
  assert.equal(result.combined[0].quotes.length, 2);
  assert.equal(result.assists.length + result.scorers.length, 0);
  assert.equal(matchProps(rows, game.id, now + 30 * 60000).combined.length, 0);
  assert.equal(matchProps([...rows, ...snapshots([], now + 1)], game.id, now + 1).combined.length, 0);
  for (const data of [[event, event], [{ ...event, live: true }], [{ ...event, home_team_id: "espn.soccer:1" }],
      [{ ...event, commence_time: seen }]]) {
    assert.equal(matchProps(snapshots(data), game.id, now).combined.length, 0);
  }
  for (const change of [{ key: "player_assists" }, { suspended_at: seen }, { period: "first_half" },
    { outcomes: [player, player] }, { outcomes: [{ ...player, side: "no" }] },
    { outcomes: [{ ...player, last_seen_at: null }] }, { outcomes: [{ ...player, price: 1.8 }] }]) {
    const changed = { ...event, bookmakers: [{ key: "fanduel", markets: [{ ...market, ...change }] }] };
    assert.equal(matchProps(snapshots([changed]), game.id, now).combined.length, 0);
  }
});

test("FanDuel assists are opt-in comparisons, including withdrawals, never match prices", () => {
  const outcome = { name: "Over", description: "Test Player", point: 0.5, price: 220 };
  const market = { key: "player_assists", last_update: source.retrieved_at, outcomes: [outcome] };
  const read = (markets: unknown[], enabled = true) =>
    bookSnapshots(booksEvent([{key:"fanduel", markets}]), "soccer", [game], source, now,
      soccerPropRequest(enabled, 3, 1).markets.split(",")).filter(s => s.book === "FanDuel");
  assert.deepEqual(read([market], false), []);
  const snaps = read([market, scorer, shotsOnTarget]);
  assert.equal(snaps.length, 1);
  assert.equal(snaps[0].market, market.key);
  assert.deepEqual(snaps[0].outcomes, [{...outcome, provider_updated_at:source.retrieved_at}]);
  const rows = [quoteRow("FanDuel", market.key, snaps[0].outcomes, now)];
  assert.equal(matchProps(rows, game.id, now).assists[0].best.book, "FanDuel");
  for (const changed of [[], [{...market, last_update: null}], [{...market, suspended_at: source.retrieved_at}],
    [{...market, outcomes:[{...outcome, point:1}]}]]) {
    const withdrawn = read(changed);
    assert.deepEqual(withdrawn[0].outcomes, []);
    assert.deepEqual(matchProps([...rows, quoteRow("FanDuel", market.key, withdrawn[0].outcomes, now+1)],
      game.id, now+1).assists, []);
  }
});

test("ESPN probe and worker use a single day and identify failing endpoint without URLs", async () => {
  assert.throws(() => scoreboardUrl("soccer", "20261205-20261212"), /one soccer schedule day/);
  const deny: typeof fetch = async (_input, init) => {
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("Accept"), "application/json");
    assert.match(headers.get("User-Agent") || "", /^VegasQuant\//);
    return new Response("private response", {status:403});
  };
  await assert.rejects(read(scoreboardUrl("soccer", "20261212"), deny), {message:"Scoreboard HTTP 403"});
  await assert.rejects(read(summaryUrl("soccer", "401878742"), deny), {message:"Summary HTTP 403"});
  const result = await read("https://example.invalid/odds?apiKey=private", async () =>
    new Response("{}", {headers:{"x-requests-remaining":"1001"}}));
  assert.equal(result.source.url, "https://example.invalid/odds");
  assert.equal(result.remaining, 1001);
});

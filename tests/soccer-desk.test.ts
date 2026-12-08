import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  dates,
  scoreboardGames,
  normalizeMarkets,
  bookSnapshots,
  scoreboardUrl,
} from "../supabase/functions/sports-sync/normalize";
import {
  linesInterval,
  SCHEDULE_DAYS,
} from "../supabase/functions/sports-sync/cadence";
import {
  byDay,
  goalsTotal,
  matchState,
  soccerDesk,
  threeWay,
} from "../src/lib/soccer-desk";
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

test("Three-way prices come from one snapshot and the fair chances sum to one", () => {
  const r = threeWay(trio, now)!;
  const sum = r.fair.home + r.fair.draw + r.fair.away;
  assert.ok(Math.abs(sum - 1) < 1e-9);
  assert.ok(r.fair.home > r.fair.away && r.fair.away > r.fair.draw);
  assert.equal(r.current, true);
  // The newest snapshot is missing the draw: no backfill from an older one.
  const newer = m({
    side: "home",
    odds: 115,
    observed_at: new Date(now - 60000).toISOString(),
  });
  assert.equal(threeWay([...trio, newer], now), null);
  assert.equal(threeWay(trio.slice(0, 2), now), null);
  assert.equal(threeWay(trio, now + 4 * 3600000), null, "too old");
});

test("The goals line is the balanced Over/Under pair from the newest snapshot", () => {
  const t = (direction: "Over" | "Under", line: number, odds: number) =>
    m({ market: "totals", direction, line, odds });
  const total = goalsTotal(
    [
      t("Over", 1.5, -300),
      t("Under", 1.5, 220),
      t("Over", 2.5, -110),
      t("Under", 2.5, -110),
      t("Over", 3.5, 200),
    ],
    now,
  )!;
  assert.equal(total.line, 2.5);
  assert.equal(goalsTotal([t("Over", 2.5, -110)], now), null);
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
  assert.equal(started.state, "live");
  assert.equal(started.result, null);
  assert.equal(matchState({ ...game, completed: true }, now), "final");
  assert.equal(matchState({ ...game, status: "STATUS_POSTPONED" }, now), "off");
  assert.equal(byDay(soccerDesk(page, now)).length, 1);
});

test("The soccer page is linked from the lobby and reads only sports_home", () => {
  const desk = readFileSync("src/components/sport/soccer-desk.tsx", "utf8");
  assert.match(desk, /rpc\("sports_home", \{\s*p_sport: "soccer"/);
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

test("Fixtures are collected as far ahead as the desk shows", () => {
  const desk = readFileSync("src/components/sport/soccer-desk.tsx", "utf8");
  const shown = Number(/p_days: (\d+)/.exec(desk)![1]);
  assert.equal(SCHEDULE_DAYS.soccer, shown);
  // Yesterday through the last shown day, in New York dates.
  assert.equal(dates(now, 1, SCHEDULE_DAYS.soccer).length, shown + 2);
  assert.match(
    readFileSync("supabase/functions/sports-sync/index.ts", "utf8"),
    /dates\(now, 1, SCHEDULE_DAYS\[sport\] \?\? 7\)/,
  );
});

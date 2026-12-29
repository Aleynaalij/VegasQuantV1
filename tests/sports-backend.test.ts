import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import {
  scoreboardGames,
  normalizeMarkets,
  gameForEvent,
  sameName,
  scoreboardUrl,
  bookSnapshots,
  BOOKMAKERS,
} from "../supabase/functions/sports-sync/normalize";
import {
  beats,
  bookQuotes,
  BEST_MAX_AGE_MS,
  selectionKey,
} from "../src/lib/best-price";
import { parseResult } from "../supabase/functions/sports-results/parse";
import { gradeSportMarket } from "../src/lib/sport-grading";
import { sportSlotPool, marketSlotPool } from "../src/lib/slot-markets";
import { spinSportTicket } from "../src/lib/vq-slots";
import type {
  SportPage,
  SportGame,
  SportMarket,
} from "../src/lib/sport-contract";
const page = JSON.parse(
  readFileSync("tests/fixtures/sports/nhl/page.json", "utf8"),
) as SportPage;
const game = page.games[0],
  now = Date.parse("2026-10-31T12:00:00Z"),
  source = game.source;
const e = {
  sport_key: "icehockey_nhl",
  id: "event1",
  home_team: game.home.name,
  away_team: game.away.name,
  commence_time: game.start_time,
  bookmakers: [
    {
      key: "fanduel",
      last_update: source.retrieved_at,
      markets: [
        {
          key: "h2h",
          outcomes: [
            { name: game.home.name, price: -110 },
            { name: game.away.name, price: 100 },
          ],
        },
      ],
    },
  ],
};
test("NHL and college schedule queries preserve sport-specific coverage", () => {
  assert.ok(!scoreboardUrl("nhl", "20261031").includes("groups"));
  assert.ok(scoreboardUrl("ncaab", "20261102").includes("groups=50"));
  const body = {
    events: [
      {
        id: "12",
        season: { type: 2, year: 2027 },
        competitions: [
          {
            date: game.start_time,
            competitors: [
              { homeAway: "home", team: { id: "1", displayName: "A" } },
              { homeAway: "away", team: { id: "2", displayName: "B" } },
            ],
            status: { type: { state: "pre", name: "STATUS_SCHEDULED" } },
          },
        ],
      },
    ],
  };
  const rows = scoreboardGames(body, "nhl", source);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].home_score, null);
  assert.equal(rows[0].neutral_site, null);
  assert.equal(rows[0].home.id, "nhl:espn:1");
});
test("Exact sport/game/FanDuel binding, freshness and two-way moneyline", () => {
  const a = normalizeMarkets([e], "nhl", [game], source, now);
  assert.equal(a.length, 2);
  assert.equal(a[0].settlement, "including_overtime_shootout");
  assert.equal(normalizeMarkets([e], "ncaab", [game], source, now).length, 0);
  assert.equal(
    normalizeMarkets([{ ...e, home_team: "Wrong" }], "nhl", [game], source, now)
      .length,
    0,
  );
  const three = structuredClone(e);
  three.bookmakers[0].markets[0].outcomes.push({ name: "Draw", price: 300 });
  assert.equal(normalizeMarkets([three], "nhl", [game], source, now).length, 0);
  assert.equal(
    normalizeMarkets([e], "nhl", [game], source, now + 31 * 60000).length,
    0,
  );
});
test("College whitelist takes totals, rejects props and preserves negative spreads", () => {
  const g = { ...game, sport: "ncaab" } as SportGame;
  const event = {
    ...e,
    sport_key: "basketball_ncaab",
    bookmakers: [
      {
        key: "fanduel",
        last_update: source.retrieved_at,
        markets: [
          {
            key: "totals",
            outcomes: [{ name: "Over", point: 140, price: -110 }],
          },
          {
            key: "spreads",
            outcomes: [{ name: game.home.name, point: -3.5, price: -110 }],
          },
          {
            key: "player_points",
            outcomes: [
              {
                name: "Over",
                description: "A Player",
                point: 18.5,
                price: -110,
              },
            ],
          },
        ],
      },
    ],
  };
  const rows = normalizeMarkets([event], "ncaab", [g], source, now);
  assert.deepEqual(
    rows.map((r) => [r.market, r.direction, r.line, r.settlement]),
    [
      ["totals", "Over", 140, "including_overtime"],
      ["spreads", null, -3.5, "including_overtime"],
    ],
  );
  assert.match(
    rows[0].settlement_note,
    /total landing exactly on the line pushes/,
  );
});
test("Hockey player points/goals exact directions and shootout exclusion", () => {
  const event = {
    ...e,
    bookmakers: [
      {
        key: "fanduel",
        last_update: source.retrieved_at,
        markets: [
          {
            key: "player_points",
            outcomes: [
              {
                name: "Over",
                description: "Sample Player",
                point: 0.5,
                price: -110,
              },
            ],
          },
          {
            key: "player_goal_scorer_anytime",
            outcomes: [
              { name: "Yes", description: "Sample Player", price: 200 },
            ],
          },
        ],
      },
    ],
  };
  const rows = normalizeMarkets([event], "nhl", [game], source, now);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].settlement, "skater_stats_excluding_shootout");
  assert.equal(rows[1].line, null);
});
test("Final grading handles pushes, DNP, missing identity and conflict", () => {
  const m = page.markets[0];
  const final = { status: "FINAL", away_score: 3, home_score: 2 };
  assert.equal(gradeSportMarket(m, final), "WIN");
  assert.equal(
    gradeSportMarket({ ...m, market: "spreads", line: -1 }, final),
    "PUSH",
  );
  assert.equal(
    gradeSportMarket(
      { ...m, market: "totals", line: 5, direction: "Under" },
      final,
    ),
    "PUSH",
  );
  assert.equal(
    gradeSportMarket(m, { ...final, status: "CONFLICT" }),
    "PENDING",
  );
  const prop = {
    ...m,
    market: "player_points",
    athlete_id: "9",
    line: 0.5,
    direction: "Over",
  } as SportMarket;
  assert.equal(gradeSportMarket(prop, { ...final, players: [] }), "PENDING");
  assert.equal(
    gradeSportMarket(prop, {
      ...final,
      players: [{ athlete_id: "9", played: false, points: null, goals: null }],
    }),
    "VOID",
  );
});
test("Slots keeps different skaters at the same threshold when selection is a direction", () => {
  const prop: SportMarket = {
    ...page.markets[0],
    market: "player_points",
    selection: "Over",
    side: null,
    direction: "Over",
    line: 0.5,
    player: "First skater",
    athlete_id: "1",
  };
  const rows = sportSlotPool(
    {
      ...page,
      markets: [
        prop,
        {
          ...prop,
          id: "another-quote",
          player: "Second skater",
          athlete_id: "2",
        },
      ],
    },
    "nhl",
    now,
  );
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].selection_group, rows[1].selection_group);
});
test("Sport-filtered Slots never mixes sports or adds college props", () => {
  const rows = sportSlotPool(page, "nhl", now);
  assert.equal(rows.length, 1);
  assert.equal(sportSlotPool(page, "ncaab", now).length, 0);
  assert.equal(sportSlotPool({ ...page, access: false }, "nhl", now).length, 0);
  assert.throws(
    () => spinSportTicket("ncaab", rows, null, Math.random, now),
    /Eight/,
  );
  assert.equal(rows[0].sport, "nhl");
});
test("Slots refuses future fixtures with closed or live source status despite unexpired quotes", () => {
  for (const sport of ["nhl", "ncaab"] as const) {
    const p = {
      ...page,
      sport,
      games: page.games.map((g) => ({ ...g, sport })),
      markets: page.markets.map((m) => ({ ...m, sport })),
    };
    assert.ok(sportSlotPool(p, sport, now).length > 0);
    for (const status of [
      "STATUS_POSTPONED",
      "STATUS_CANCELED",
      "STATUS_SUSPENDED",
      "STATUS_FINAL",
      "STATUS_IN_PROGRESS",
      "STATUS_HALFTIME",
      "STATUS_END_PERIOD",
    ]) {
      assert.equal(
        sportSlotPool(
          {
            ...p,
            games: p.games.map((g) => ({ ...g, status, completed: false })),
          },
          sport,
          now,
        ).length,
        0,
        status,
      );
    }
  }
});
test("Final parser rejects foreign teams and missing rows rather than inventing zero", () => {
  assert.throws(
    () => parseResult({ header: { id: "x" } }, game, source),
    /identity/,
  );
  const data = {
    header: {
      id: game.provider_id,
      competitions: [
        {
          status: { type: { completed: true, name: "STATUS_FINAL" } },
          competitors: [
            {
              team: { id: game.away.provider_id },
              homeAway: "away",
              score: "2",
            },
            {
              team: { id: game.home.provider_id },
              homeAway: "home",
              score: "1",
            },
          ],
        },
      ],
    },
    boxscore: { players: [] },
  };
  assert.throws(
    () => parseResult(data, game, source),
    /Missing player|conservation/,
  );
});
test("Public contract excludes archived raw provider response body", () => {
  const withBody = { ...source, body: "RAW_ARCHIVE_ONLY" };
  const rows = normalizeMarkets([e], "nhl", [game], withBody, now);
  assert.ok(!("body" in rows[0].source));
});
test("Neutral-site reversed provider orientation binds the exact team, never the other side", () => {
  const g = { ...game, neutral_site: true };
  const swapped = { ...e, home_team: e.away_team, away_team: e.home_team };
  const rows = normalizeMarkets([swapped], "nhl", [g], source, now);
  assert.equal(rows.length, 2);
  assert.equal(rows.find((m) => m.selection === g.home.name)?.side, "home");
  assert.equal(
    normalizeMarkets([swapped], "nhl", [game], source, now).length,
    0,
  );
});

test("Other books are snapshots for Best only; FanDuel markets never include them", () => {
  assert.equal(
    BOOKMAKERS,
    "fanduel,draftkings,betmgm,williamhill_us,betrivers,fanatics",
  );
  const many = structuredClone(e) as typeof e;
  many.bookmakers.push(
    {
      key: "draftkings",
      last_update: source.retrieved_at,
      markets: [
        {
          key: "h2h",
          outcomes: [
            { name: game.home.name, price: 105 },
            { name: game.away.name, price: -125 },
          ],
        },
      ],
    },
    {
      key: "williamhill_us",
      last_update: source.retrieved_at,
      markets: [
        {
          key: "h2h",
          outcomes: [
            { name: game.home.name, price: -115 },
            { name: game.away.name, price: 50 },
          ],
        },
      ],
    },
    { key: "bovada", last_update: source.retrieved_at, markets: [] },
  );
  const fanduel = normalizeMarkets([many], "nhl", [game], source, now);
  assert.equal(fanduel.length, 2);
  assert.ok(fanduel.every((m) => m.book === "FanDuel"));
  const snaps = bookSnapshots([many], "nhl", [game], source, now);
  assert.deepEqual(
    snaps.map((s) => [s.book, s.market, s.outcomes.length]),
    [
      ["DraftKings", "h2h", 2],
      // An invalid price is dropped exactly as it would be for FanDuel.
      ["Caesars", "h2h", 1],
    ],
  );
  assert.deepEqual(snaps[0].outcomes[0], { name: "home", price: 105 });
  // Keyed like the page compares a FanDuel market: side, line, player.
  const q = bookQuotes(
    snaps.map((s) => ({
      game_id: s.game_id,
      observed_at: s.observed_at,
      payload: { book: s.book, market: s.market, outcomes: s.outcomes },
    })),
    now,
    BEST_MAX_AGE_MS,
  );
  const home = fanduel.find((m) => m.side === "home")!;
  assert.equal(
    beats(
      q,
      selectionKey(home.game_id, home.market, "", "home", home.line),
      home.odds,
    )?.book,
    "DraftKings",
  );
});

test("A book that withdraws a market gets an empty snapshot, so its old price stops counting", () => {
  const withDk = structuredClone(e) as typeof e;
  withDk.bookmakers.push({
    key: "draftkings",
    last_update: source.retrieved_at,
    markets: [
      {
        key: "h2h",
        outcomes: [
          { name: game.home.name, price: 105 },
          { name: game.away.name, price: -125 },
        ],
      },
    ],
  });
  const first = bookSnapshots([withDk], "nhl", [game], source, now, ["h2h"]);
  // Every other book gets a snapshot for the requested market; only DraftKings has prices.
  assert.deepEqual(first.map((s) => [s.book, s.outcomes.length]).sort(), [
    ["BetMGM", 0],
    ["BetRivers", 0],
    ["Caesars", 0],
    ["DraftKings", 2],
    ["Fanatics", 0],
  ]);
  const asRows = (snaps: typeof first) =>
    snaps.map((s) => ({
      game_id: s.game_id,
      observed_at: s.observed_at,
      payload: { book: s.book, market: s.market, outcomes: s.outcomes },
    }));
  assert.equal(
    beats(
      bookQuotes(asRows(first), now, BEST_MAX_AGE_MS),
      selectionKey(game.id, "h2h", "", "home", null),
      -110,
    )?.book,
    "DraftKings",
    "before the withdrawal DraftKings is best",
  );
  // Ten minutes later DraftKings sends the market empty (or drops it): an empty snapshot replaces it.
  const pulled = structuredClone(withDk);
  pulled.bookmakers[1].markets[0].outcomes = [];
  const dropped = structuredClone(e);
  for (const later of [pulled, dropped]) {
    const second = bookSnapshots(
      [later],
      "nhl",
      [game],
      source,
      now + 10 * 60000,
      ["h2h"],
    );
    const rows = [...first, ...second].map((s) => ({
      game_id: s.game_id,
      observed_at: s.observed_at,
      payload: { book: s.book, market: s.market, outcomes: s.outcomes },
    }));
    const q = bookQuotes(rows, now + 10 * 60000, BEST_MAX_AGE_MS);
    assert.equal(
      beats(q, selectionKey(game.id, "h2h", "", "home", null), -110),
      null,
    );
  }
  // Markets outside the sport's scope are never requested snapshots.
  assert.equal(
    bookSnapshots([e], "ncaab", [game], source, now, ["player_points"]).length,
    0,
  );
});

test("NHL shots on goal: FanDuel only, own quote timestamp, ungraded", () => {
  const lines = [
    { name: "Over", description: "Fixture skater", point: 2.5, price: -115 },
    { name: "Under", description: "Fixture skater", point: 2.5, price: -105 },
  ];
  const sg = {
    key: "player_shots_on_goal",
    last_update: new Date(now - 60000).toISOString(),
    outcomes: lines,
  };
  const provider = {
    ...e,
    bookmakers: [{ ...e.bookmakers[0], markets: [sg] }],
  };
  const quotes = normalizeMarkets(provider, "nhl", [game], source, now);
  assert.equal(quotes.length, 2);
  assert.equal(quotes[0].market, "player_shots_on_goal");
  assert.equal(quotes[0].line, 2.5);
  assert.equal(quotes[0].settlement, "skater_stats_excluding_shootout");
  assert.match(quotes[0].settlement_note, /shootout attempts do not/);
  // A bookmaker-level time is not the shots line's own time.
  const noOwnTime = {
    ...provider,
    bookmakers: [
      {
        ...provider.bookmakers[0],
        last_update: new Date(now - 60000).toISOString(),
        markets: [{ ...sg, last_update: undefined }],
      },
    ],
  };
  assert.equal(
    normalizeMarkets(noOwnTime, "nhl", [game], source, now).length,
    0,
  );
  // Other books never price shots here, neither as markets nor as comparison snapshots.
  const dk = {
    ...provider,
    bookmakers: [{ ...provider.bookmakers[0], key: "draftkings" }],
  };
  assert.equal(
    normalizeMarkets(dk, "nhl", [game], source, now, "draftkings").length,
    0,
  );
  assert.equal(
    bookSnapshots(dk, "nhl", [game], source, now, [
      "player_points",
      "player_shots_on_goal",
    ]).some((q) => q.market === "player_shots_on_goal"),
    false,
  );
  assert.equal(
    gradeSportMarket({ ...quotes[0], id: "sog", athlete_id: "1" }, {
      status: "FINAL",
      away_score: 3,
      home_score: 2,
      players: [{ athlete_id: "1", played: true, goals: 3, points: 3 }],
    } as Parameters<typeof gradeSportMarket>[1]),
    "PENDING",
  );
});

test("NHL shots on goal SQL: guarded patch, paired Save, 300 cap kept, rollback (pglite)", () => {
  execFileSync(process.execPath, ["tests/sql/nhl-shots-on-goal.mjs"], {
    stdio: "pipe",
  });
});

test("NCAAB exact observed roster aliases retain canonical side, reject ambiguity and stale/different games", () => {
 const names = [
  ["Oklahoma St Cowboys", "Oklahoma State Cowboys"],
  ["Texas A&M-CC Islanders", "Texas A&M-Corpus Christi Islanders"],
  ["Coppin St Eagles", "Coppin State Eagles"],
  ["Delaware St Hornets", "Delaware State Hornets"],
  ["LIU Sharks", "Long Island University Sharks"],
  ["South Carolina St Bulldogs", "South Carolina State Bulldogs"],
  ["Florida St Seminoles", "Florida State Seminoles"],
  ["Albany Great Danes", "UAlbany Great Danes"],
  ["Indiana St Sycamores", "Indiana State Sycamores"],
  ["Mt. St. Mary's Mountaineers", "Mount St. Mary's Mountaineers"],
  ["Miss Valley St Delta Devils", "Mississippi Valley State Delta Devils"],
  ["Norfolk St Spartans", "Norfolk State Spartans"],
  ["Seattle Redhawks", "Seattle U Redhawks"],
  ["Northwestern St Demons", "Northwestern State Demons"],
  ["Alcorn St Braves", "Alcorn State Braves"],
  ["Chicago St Cougars", "Chicago State Cougars"],
  ["Illinois St Redbirds", "Illinois State Redbirds"],
  ["New Orleans Privateers", "LSU New Orleans Privateers"],
  ["Kansas St Wildcats", "Kansas State Wildcats"],
  ["Michigan St Spartans", "Michigan State Spartans"],
  ["Prairie View Panthers", "Prairie View A&M Panthers"],
  ["Murray St Racers", "Murray State Racers"],
  ["Morgan St Bears", "Morgan State Bears"],
  ["Fresno St Bulldogs", "Fresno State Bulldogs"],
  ["Arizona St Sun Devils", "Arizona State Sun Devils"],
  ["San Diego St Aztecs", "San Diego State Aztecs"],
  ["South Dakota St Jackrabbits", "South Dakota State Jackrabbits"],
 ];
 for (const [bookName,espnName] of names) {
  const g = {...game,sport:"ncaab",home:{...game.home,name:espnName,short_name:espnName},away:{...game.away,name:"Fixture Opponent",short_name:"Fixture Opponent"},neutral_site:false} as SportGame;
  const incoming = {...e,sport_key:"basketball_ncaab",home_team:bookName,away_team:g.away.name,commence_time:g.start_time,bookmakers:[{key:"fanduel",last_update:source.retrieved_at,markets:[{key:"h2h",outcomes:[{name:bookName,price:-110},{name:g.away.name,price:100}]}]}]};
  assert.equal(gameForEvent(incoming,[g])?.id,g.id,bookName);
  const out=normalizeMarkets([incoming],"ncaab",[g],source,now);
  assert.deepEqual(out.map(x=>[x.side,x.selection]),[["home",espnName],["away",g.away.name]],bookName);
  assert.equal(gameForEvent({...incoming,home_team:bookName+" bogus"},[g]),null);
  assert.equal(gameForEvent({...incoming,away_team:"Wrong opponent"},[g]),null);
  assert.equal(gameForEvent({...incoming,commence_time:new Date(Date.parse(g.start_time)+16*60000).toISOString()},[g]),null);
  assert.equal(gameForEvent({...incoming,away_team:bookName,home_team:g.away.name},[g]),null);
  assert.equal(gameForEvent(incoming,[g,{...g,id:"duplicate"}]),null);
  assert.equal(gameForEvent(incoming,[{...g,sport:"nhl"}]),null);
  assert.equal(normalizeMarkets([incoming],"ncaab",[g],source,now+31*60000).length,0);
 }
 // No generic "St" substitution; different Saint/State schools must remain distinct.
 const g={...game,sport:"ncaab",home:{...game.home,name:"Example State Saints",short_name:"Example State Saints"}} as SportGame;
 assert.equal(gameForEvent({...e,home_team:"Example St Saints"},[g]),null);
});


test("NCAAB college aliases reject unobserved Saint/State and Mount rewrites", () => {
  const unsafePairs = [
    ["North St Angels", "North State Angels"],
    ["Mt Fictional Falcons", "Mount Fictional Falcons"],
    ["Example St Saints", "Example State Saints"],
  ];
  for (const [bookName, espnName] of unsafePairs) {
    assert.equal(sameName(bookName, espnName, "ncaab"), false, bookName);
    const g = {...game, sport:"ncaab", home:{...game.home,name:espnName,short_name:espnName}, neutral_site:false} as SportGame;
    const incoming = {...e, sport_key:"basketball_ncaab", home_team:bookName, away_team:g.away.name, commence_time:g.start_time};
    // The only in-window fixture is the wrong school. The intended school may
    // exist outside the 15-minute window; neither absence nor uniqueness permits substitution.
    const intended = {...g,id:"intended",home:{...g.home,name:bookName,short_name:bookName},start_time:new Date(Date.parse(g.start_time)+16*60000).toISOString()} as SportGame;
    assert.equal(gameForEvent(incoming,[g]),null,bookName);
    assert.equal(gameForEvent(incoming,[g,intended]),null,bookName);
    assert.equal(gameForEvent(incoming,[g,{...intended,start_time:g.start_time}])?.id,"intended",bookName);
  }
  assert.equal(sameName("Mt. St. Mary's Mountaineers", "Mount St. Mary's Mountaineers", "ncaab"),true);
});

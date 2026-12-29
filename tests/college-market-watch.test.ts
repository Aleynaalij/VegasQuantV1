import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { collegeMarketCoverage, collegeMarketWatch } from "../src/lib/college-market-watch";
import type {
  SportGame,
  SportMarket,
  SportPage,
} from "../src/lib/sport-contract";

const NOW = Date.parse("2026-12-04T18:00:00Z");
const time = (min: number) => new Date(NOW + min * 60_000).toISOString();

const game = (changes: Partial<SportGame> = {}) =>
  ({
    id: "next-game",
    slug: "men-away-home",
    sport: "ncaab",
    start_time: time(60),
    completed: false,
    start_time_tbd: false,
    status: "STATUS_SCHEDULED",
    ...changes,
  }) as SportGame;

const row = (changes: Partial<SportMarket> = {}) =>
  ({
    game_id: "next-game",
    sport: "ncaab",
    book: "FanDuel",
    period: "full_game",
    market: "h2h",
    side: "home",
    odds: -120,
    observed_at: time(-5),
    expires_at: time(15),
    ...changes,
  }) as SportMarket;

const watch = (games: SportGame[], markets: SportMarket[], access = true) =>
  collegeMarketWatch({ sport: "ncaab", access, games, markets }, NOW);

test("college watch exposes both verified sides and distinct quote times", () => {
  const rows = [
    row(),
    row({ side: "away", odds: 110 }),
    row({
      market: "spreads",
      side: "home",
      line: -1.5,
      observed_at: time(-40),
      expires_at: time(-10),
    }),
    row({
      market: "spreads",
      side: "away",
      line: 1.5,
      odds: 105,
      observed_at: time(-40),
      expires_at: time(-10),
    }),
  ];
  const games = [game()];
  const [q] = watch(games, rows);
  assert.equal(q.game.slug, "men-away-home");
  assert.equal(q.moneyline?.current, true);
  assert.equal(q.moneyline?.away.odds, 110);
  assert.equal(q.spread?.current, false);
  assert.equal(q.spread?.home.line, -1.5);
  assert.equal(q.spread?.observedAt, time(-40));
  assert.deepEqual(watch(games, rows, false), []);
  assert.deepEqual(
    collegeMarketWatch(
      { sport: "nhl", access: true, games, markets: rows } as SportPage,
      NOW,
    ),
    [],
  );
});

test("college watch rejects incomplete newest snapshots, other sportsbooks and nonopposing spreads", () => {
  assert.deepEqual(
    watch([game()], [row(), row({ side: "away", observed_at: time(-6) })]),
    [],
  );
  assert.deepEqual(
    watch(
      [game()],
      [row(), row({ side: "away", book: "DraftKings" as never })],
    ),
    [],
  );
  assert.deepEqual(
    watch(
      [game()],
      [
        row({ market: "spreads", line: -1.5 }),
        row({ market: "spreads", side: "away", line: 2.5 }),
      ],
    ),
    [],
  );
});

test("college watch rejects future quotes, unknown/closed games and malformed slugs", () => {
  const pair = [row(), row({ side: "away" })];
  // An hours-old quote held until tip-off (holdUntilStart) still shows, as current (Mike, Dec 29).
  const held = watch(
    [game()],
    pair.map((r) => ({ ...r, observed_at: time(-300), expires_at: time(60) })),
  );
  assert.equal(held.length, 1);
  assert.equal(held[0].moneyline?.current, true);
  assert.deepEqual(
    watch(
      [game()],
      pair.map((r) => ({ ...r, observed_at: time(1) })),
    ),
    [],
  );
  for (const changes of [
    { completed: true },
    { start_time_tbd: true },
    { start_time: time(-1) },
    { status: "STATUS_POSTPONED" },
    { status: "STATUS_IN_PROGRESS" },
    { slug: "../bad" },
  ])
    assert.deepEqual(watch([game(changes)], pair), []);
});

test("CBB mounts the member market watch using the already loaded sports_home result", () => {
  const desk = readFileSync("src/components/sport/sport-desk.tsx", "utf8");
  const display = readFileSync(
    "src/components/sport/college-market-watch.tsx",
    "utf8",
  );
  assert.match(desk, /sport === "ncaab" && page \? \(/);
  assert.match(desk, /<CollegeMarketWatch page=\{page\} now=\{now\} \/>/);
  assert.match(display, /Older snapshot · refresh needed/);
  assert.match(display, /game\.neutral_site === true \? " vs\. " : " at "/);
  assert.match(
    display,
    /gameHubPath\("ncaab", game.slug\)/,
  );
  assert.doesNotMatch(display, /\.rpc\(|fetch\(/);
});

test("college watch shows the game total only as one Over/Under pair at one line", () => {
  const over = row({
    market: "totals",
    side: null,
    direction: "Over",
    line: 141.5,
    odds: -110,
  });
  const under = row({
    market: "totals",
    side: null,
    direction: "Under",
    line: 141.5,
    odds: -110,
  });
  const [only] = watch([game()], [over, under]);
  assert.equal(only.moneyline, null);
  assert.equal(only.total?.over.line, 141.5);
  assert.equal(only.total?.current, true);
  // Mismatched lines, a missing side or mixed snapshots are never shown as a total.
  assert.equal(watch([game()], [over, { ...under, line: 142.5 }]).length, 0);
  assert.equal(watch([game()], [over]).length, 0);
  assert.equal(
    watch([game()], [over, { ...under, observed_at: time(-30) }]).length,
    0,
  );
  const desk = readFileSync(
    "src/components/sport/college-market-watch.tsx",
    "utf8",
  );
  assert.match(desk, /<dt>Total<\/dt>/);
});


test("coverage counts unique upcoming games, not quotes, and separates older-only, missing and partial", () => {
  const games = [game(), game(), game({id:"old"}), game({id:"missing"}), game({id:"partial"}), game({id:"final", completed:true})];
  const markets = [
    row(), row({side:"away"}),
    row({game_id:"old", expires_at:time(-1)}), row({game_id:"old",side:"away",expires_at:time(-1)}),
    row({game_id:"partial"}),
    row({market:"totals",side:null,direction:"Over",line:150}),
    row({market:"totals",side:null,direction:"Under",line:150}),
    row({game_id:"final"}), row({game_id:"final",side:"away"}),
  ];
  const page = {sport:"ncaab" as const, access:true, games, markets};
  assert.deepEqual(collegeMarketCoverage(page,NOW),{eligible:4,current:1,olderOnly:1,moneyline:1,spread:0,total:1});
  assert.equal(collegeMarketCoverage({...page,access:false},NOW),null);
  assert.deepEqual(collegeMarketCoverage({...page,games:[],markets:[]},NOW),{eligible:0,current:0,olderOnly:0,moneyline:0,spread:0,total:0});
  const display=readFileSync("src/components/sport/college-market-watch.tsx","utf8");
  assert.match(display,/does not establish whether the book has posted lines/);
});

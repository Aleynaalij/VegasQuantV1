import test from "node:test";
import assert from "node:assert/strict";
import {
  boxingBouts,
  boxingCard,
  boxingDue,
  boxingLive,
} from "../supabase/functions/boxing-sync/propline-boxing";
import { fightSnapshots } from "../supabase/functions/fight-sync/propline-fights";
import { liveSnapshots } from "../supabase/functions/live-sync/propline-live";
import { boxingBoard, boxingCheckedAt, boxingStale, type BoxingBout } from "../src/lib/use-boxing";

// Synthetic fighters and prices only.
const NOW = Date.parse("2030-03-02T20:00:00Z");
const iso = (ms: number) => new Date(NOW + ms).toISOString();
const H = 3600000;
const market = (key: string, outcomes: unknown[], over = {}) => ({
  key,
  last_update: iso(-30000),
  outcomes,
  ...over,
});
const event = (over: Record<string, unknown>) => ({
  id: "700001",
  sport_key: "boxing",
  commence_time: iso(26 * H),
  away_team: "Tomas Varga",
  home_team: "Eli Brandt",
  live: false,
  bookmakers: [
    {
      key: "draftkings",
      markets: [
        market("h2h", [
          { name: "Tomas Varga", price: -180 },
          { name: "Eli Brandt", price: 150 },
        ]),
        market("total_rounds", [
          { name: "Over", point: 9.5, price: -115 },
          { name: "Under", point: 9.5, price: -105 },
        ]),
        market("fight_distance", [
          { name: "Yes", price: 120 },
          { name: "No", price: -150 },
        ]),
      ],
    },
    {
      key: "somebook",
      markets: [market("h2h", [{ name: "Tomas Varga", price: -170 }])],
    },
  ],
  ...over,
});

test("boxing bouts: PropLine events become bouts, unusable ones are skipped", () => {
  const data = [
    event({}),
    event({
      id: "700002",
      away_team: "Rui Sato",
      home_team: "Kai Moreno",
      live: true,
      commence_time: iso(-H),
    }),
    event({ id: "abc", away_team: "A One", home_team: "B Two" }),
    event({ id: "700003", away_team: "Same Name", home_team: "same name" }),
    event({
      id: "700004",
      away_team: "Old Fight",
      home_team: "Long Gone",
      commence_time: iso(-13 * H),
    }),
    event({
      id: "700005",
      away_team: "Far Off",
      home_team: "Next Year",
      commence_time: iso(31 * 24 * H),
    }),
    event({
      id: "700006",
      is_outright: true,
      away_team: "Belt",
      home_team: "Winner",
    }),
  ];
  const bouts = boxingBouts(data, NOW);
  assert.deepEqual(
    bouts.map((b) => [b.id, b.away, b.home, b.live]),
    [
      ["700001", "Tomas Varga", "Eli Brandt", false],
      ["700002", "Rui Sato", "Kai Moreno", true],
    ],
  );
  assert.throws(() => boxingBouts({}, NOW));
});

test("boxing bouts: two events naming the same two fighters keep neither", () => {
  const bouts = boxingBouts(
    [
      event({}),
      event({
        id: "700009",
        away_team: "Eli Brandt",
        home_team: "Tomas Varga",
      }),
    ],
    NOW,
  );
  assert.equal(bouts.length, 0);
});

test("boxing pregame: our books' moneyline, rounds and distance stored under the event id", () => {
  const data = [event({})];
  const [b] = boxingBouts(data, NOW);
  const snaps = fightSnapshots(data, boxingCard(b), NOW);
  assert.deepEqual(
    snaps.map((s) => [s.event_id, s.bout_id, s.book, s.market]).sort(),
    [
      ["700001", "700001", "DraftKings", "fight_distance"],
      ["700001", "700001", "DraftKings", "h2h"],
      ["700001", "700001", "DraftKings", "total_rounds"],
    ],
  );
  assert.equal(snaps[0].starts_at, iso(26 * H));
});

test("boxing pregame: a bout past its listed start but not live keeps its prices", () => {
  const data = [event({ commence_time: iso(-2 * H) })];
  const [b] = boxingBouts(data, NOW);
  assert.equal(fightSnapshots(data, boxingCard(b), NOW, true).length, 3);
  // UFC (ESPN start times) still stops at the start.
  assert.equal(fightSnapshots(data, boxingCard(b), NOW).length, 0);
});

test("boxing live: in-fight moneyline and rounds total by PropLine side; suspensions kept", () => {
  const data = [
    event({ id: "700002", live: true, commence_time: iso(-H) }),
    event({
      id: "700010",
      away_team: "Noa Lind",
      home_team: "Ivo Petrov",
      live: true,
      commence_time: iso(-2 * H),
      bookmakers: [
        {
          key: "fanduel",
          markets: [
            market("h2h", [
              { name: "Noa Lind", price: 250, suspended_at: iso(-10000) },
              { name: "Ivo Petrov", price: -320 },
            ]),
          ],
        },
      ],
    }),
  ];
  const bouts = boxingBouts(data, NOW);
  const live = liveSnapshots(data, boxingLive(bouts), NOW, "boxing");
  const dk = live.filter((s) => s.game_id === "700002");
  assert.deepEqual(
    dk.map((s) => [s.book, s.market, s.outcomes]),
    [
      [
        "DraftKings",
        "h2h",
        [
          { side: "away", point: null, price: -180 },
          { side: "home", point: null, price: 150 },
        ],
      ],
      [
        "DraftKings",
        "totals",
        [
          { side: "over", point: 9.5, price: -115 },
          { side: "under", point: 9.5, price: -105 },
        ],
      ],
    ],
  );
  const fd = live.find((s) => s.game_id === "700010");
  assert.equal(fd?.suspended, true);
  assert.deepEqual(fd?.outcomes, []);
  // A live bout is never stored as a pregame price.
  assert.equal(fightSnapshots(data, boxingCard(bouts[0]), NOW, true).length, 0);
});

test("boxing gate: PropLine is asked on refresh minutes or while a listed bout is due", () => {
  const seen = iso(-5 * 60000);
  assert.equal(boxingDue([], NOW, true), true);
  assert.equal(boxingDue([], NOW, false), false);
  assert.equal(
    boxingDue([{ starts_at: iso(5 * 60000), seen_at: seen }], NOW, false),
    true,
  );
  assert.equal(
    boxingDue([{ starts_at: iso(-6 * H), seen_at: seen }], NOW, false),
    true,
  );
  assert.equal(
    boxingDue([{ starts_at: iso(2 * H), seen_at: seen }], NOW, false),
    false,
  );
  // No longer listed by PropLine: the fight is over or off.
  assert.equal(
    boxingDue([{ starts_at: iso(-H), seen_at: iso(-30 * 60000) }], NOW, false),
    false,
  );
});

test("boxing board: live first, then by start; bouts PropLine dropped leave", () => {
  const b = (
    id: string,
    start: number,
    live = false,
    seen = -60000,
  ): BoxingBout => ({
    id,
    away: "A " + id,
    home: "B " + id,
    starts_at: iso(start),
    live,
    seen_at: iso(seen),
  });
  const out = boxingBoard(
    [b("3", 5 * H), b("1", 2 * H), b("2", -H, true), b("4", H, false, -2 * H)],
    NOW,
  );
  assert.deepEqual(
    out.map((x) => x.id),
    ["2", "1", "3"],
  );
});

test("boxing board: a feed outage keeps the last schedule and marks it stale", () => {
  const b = (id: string, start: number, seen: number, live = false): BoxingBout => ({
    id,
    away: "A " + id,
    home: "B " + id,
    starts_at: iso(start),
    live,
    seen_at: iso(seen),
  });
  // The feed last answered 3 hours ago (audit, Dec 12: the desk went empty in an outage).
  const rows = [b("1", 2 * H, -3 * H), b("2", 26 * H, -3 * H), b("3", -7 * H, -3 * H)];
  assert.deepEqual(
    boxingBoard(rows, NOW).map((x) => x.id),
    ["1", "2"],
    "the schedule stays; a fight that started 7 hours ago has left",
  );
  const checked = boxingCheckedAt(rows);
  assert.equal(checked, NOW - 3 * H);
  assert.equal(boxingStale(checked, NOW), true);
  // A fresh run: not stale.
  assert.equal(boxingStale(NOW - 60000, NOW), false);
  assert.equal(boxingStale(null, NOW), false);
});

test("Dubai board rejects replaced opponent even when both provider rows arrive in one fresh sync", () => {
  const now = Date.parse("2026-12-24T11:00:00Z");
  const old: BoxingBout = {
    id: "880001", home: "Nelvie Tiafack", away: "Seun Salami",
    starts_at: "2026-12-24T12:00:00Z", seen_at: "2026-12-24T10:59:00Z", live: false,
  };
  const current: BoxingBout = { ...old, id: "880002", away: "Sergio Sarabia", starts_at: "2026-12-24T15:00:00Z" };
  const unrelated: BoxingBout = { ...old, id: "880003", home: "Unrelated A", away: "Unrelated B" };
  assert.deepEqual(boxingBoard([old], now), []);
  assert.deepEqual(boxingBoard([current], now), [current]);
  assert.deepEqual(boxingBoard([old, current, unrelated], now), [unrelated, current]);
});

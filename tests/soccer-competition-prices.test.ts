import test from "node:test";
import assert from "node:assert/strict";
import {
  keys,
  type League,
} from "../supabase/functions/competition-sync/registry";
import {
  identity,
  snapshots,
} from "../supabase/functions/competition-sync/markets";
import { competitions } from "../src/lib/soccer-competitions";
import { boundPrices, competitionMatches } from "../src/lib/competition-prices";
import type { SportGame } from "../src/lib/sport-contract";
import { matchProps } from "../src/lib/soccer-desk";
import { soccerCards } from "../src/lib/soccer-player-cards";
import { soccerSlipLeg } from "../src/lib/soccer-slip";
import { saveRequest } from "../src/lib/lay-slip";
const now = Date.parse("2026-12-13T18:07Z"),
  at = new Date(now).toISOString();
const team = (name: string) => ({
  name,
  short_name: name,
  id: name,
  provider_id: name,
  abbreviation: name,
});
const source = { url: "https://example.org", sha256: "test", retrieved_at: at };
const id = "11111111-1111-4111-8111-111111111111";
test("only registered non-EPL competitions have independent odds keys", () => {
  assert.deepEqual(
    new Set(Object.keys(keys)),
    new Set(competitions.slice(1).map((x) => x[0])),
  );
  assert.equal(new Set(Object.values(keys)).size, 14);
});
for (const l of Object.keys(keys) as League[])
  test(l + " quotes stay bound through slip serialization", () => {
    const g = {
      id: l + ":123",
      provider_id: "123",
      sport: "soccer",
      home: team("Home"),
      away: team("Away"),
      start_time: new Date(now + 3600000).toISOString(),
      status: "STATUS_SCHEDULED",
      completed: false,
      start_time_tbd: false,
    } as SportGame;
    const market = "player_goal_scorer_anytime";
    const e = {
      id: "a".repeat(32),
      sport_key: keys[l],
      commence_time: g.start_time,
      home_team: "Home",
      away_team: "Away",
      bookmakers: [
        {
          key: "draftkings",
          last_update: at,
          markets: [
            {
              key: market,
              outcomes: [
                { name: "Yes", description: "Test Player", price: 200 },
              ],
            },
          ],
        },
      ],
    };
    assert.equal(identity(l, e, [g], now), g);
    for (const changed of [
      { sport_key: "soccer_epl" },
      { commence_time: at },
      { away_team: "Home" },
      { id: "bad" },
    ])
      assert.equal(identity(l, { ...e, ...changed }, [g], now), null);
    assert.equal(identity(l, e, [g, g], now), null);
    const rows = snapshots(l, g, e, source, [market], now).map((payload) => ({
      game_id: id,
      observed_at: at,
      payload,
    }));
    const binding = { game: g, id, rows };
    const bound = boundPrices(l, g, [binding], now);
    assert.ok(bound?.hasProps);
    assert.equal(boundPrices(l, g, [binding, binding], now), null);
    assert.equal(
      boundPrices(l, { ...g, home: team("Changed") }, [binding], now),
      null,
    );
    assert.equal(boundPrices(l, g, [binding], now + 3600001), null);
    const cards = soccerCards(
      [bound.match.game],
      new Map([[id, matchProps(rows, id, now)]]),
    );
    const leg = soccerSlipLeg(cards[0], cards[0].scorer!, now);
    assert.equal(leg?.book, "DraftKings");
    assert.equal(saveRequest([leg!], now)[0].game_id, id);
  });

test("competition matchday: every fixture, prices only on verified upcoming bindings", () => {
  const l: League = "esp.1";
  const game = (pid: string, start: number, extra: Partial<SportGame> = {}) =>
    ({
      id: l + ":" + pid,
      provider_id: pid,
      sport: "soccer",
      home: team("Home " + pid),
      away: team("Away " + pid),
      start_time: new Date(start).toISOString(),
      status: "STATUS_SCHEDULED",
      completed: false,
      start_time_tbd: false,
      ...extra,
    }) as SportGame;
  const priced = game("201", now + 3 * 3600000);
  const unpriced = game("202", now + 4 * 3600000);
  const final = game("203", now - 5 * 3600000, {
    status: "STATUS_FULL_TIME",
    completed: true,
  });
  const e = {
    id: "b".repeat(32),
    sport_key: keys[l],
    commence_time: priced.start_time,
    home_team: priced.home.name,
    away_team: priced.away.name,
    bookmakers: [
      {
        key: "draftkings",
        last_update: at,
        markets: [
          {
            key: "h2h",
            outcomes: [
              { name: priced.home.name, price: 120 },
              { name: "Draw", price: 230 },
              { name: priced.away.name, price: 210 },
            ],
          },
        ],
      },
    ],
  };
  const rows = snapshots(l, priced, e, source, ["h2h"], now).map((payload) => ({
    game_id: id,
    observed_at: at,
    payload,
  }));
  const data = [{ id, game: priced, rows }];
  const got = competitionMatches(l, [priced, unpriced, final], data, now);
  assert.deepEqual(
    got.matches.map((m) => [m.game.id, m.state, !!m.result]),
    [
      [id, "upcoming", true],
      [unpriced.id, "upcoming", false],
      [final.id, "final", false],
    ],
  );
  assert.equal(got.rows.length, rows.length);
  // Signed out or not a member: the fixtures, no prices.
  const out = competitionMatches(l, [priced, unpriced], null, now);
  assert.deepEqual(
    out.matches.map((m) => [m.game.id, !!m.result]),
    [
      [priced.id, false],
      [unpriced.id, false],
    ],
  );
  assert.equal(out.rows.length, 0);
});

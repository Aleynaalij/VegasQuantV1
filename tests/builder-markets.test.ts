import assert from "node:assert/strict";
import test from "node:test";
import {
  nflBuilderMarkets,
  nhlBuilderMarkets,
  type NflBuilderObservation,
} from "../src/lib/builder-markets";
import {
  legClosed,
  parseSlip,
  saveRequest,
  toggleLeg,
  type SlipLeg,
} from "../src/lib/lay-slip";
import type { SportPage } from "../src/lib/sport-contract";

const now = Date.parse("2026-12-04T18:00:00Z");
const time = (mins: number) => new Date(now + mins * 60_000).toISOString();
const game = {
  id: "nfl-game",
  away_team: "Away",
  home_team: "Home",
  kickoff: time(90),
};
function snapshot(
  mins: number,
  payload: NflBuilderObservation["payload"] = {},
): NflBuilderObservation {
  return {
    id: String(mins),
    provider: "The Odds API props",
    game_id: game.id,
    source: "https://fixture.example/nfl",
    observed_at: time(mins),
    recorded_at: time(mins),
    payload: {
      book: "FanDuel",
      market: "player_pass_yds",
      outcomes: [
        {
          description: "Quarterback A",
          name: "Over",
          point: 210.5,
          price: -110,
        },
        {
          description: "Quarterback A",
          name: "Under",
          point: 210.5,
          price: -105,
        },
      ],
      ...payload,
    },
  };
}
test("NFL lines preserve two exact sides from the newest standard yardage market", () => {
  const old = snapshot(-40);
  const latest = snapshot(-5);
  const [row] = nflBuilderMarkets(
    [game],
    [old, latest, snapshot(-2, { book: "Other" })],
    now,
  );
  assert.equal(row.stat, "PASS YDS");
  assert.equal(row.sport, "nfl");
  assert.equal(row.line, 210.5);
  assert.equal(row.expiresAt, time(55));
  assert.equal(row.over, -110);
  assert.equal(row.under, -105);
  assert.equal(
    nflBuilderMarkets(
      [game],
      [
        old,
        snapshot(-2, {
          quote_phase: "in_play",
          period: "full_game",
          outcomes: [],
        }),
      ],
      now,
    ).length,
    1,
  );
  assert.deepEqual(
    nflBuilderMarkets(
      [game],
      [snapshot(-2, { quote_phase: "in_play", period: "full_game" })],
      now,
    ),
    [],
  );
  assert.deepEqual(
    nflBuilderMarkets([game], [old, snapshot(-2, { outcomes: [] })], now),
    [],
  );
  assert.deepEqual(
    nflBuilderMarkets(
      [game],
      [snapshot(-2, { market: "player_pass_yds_alternate" })],
      now,
    ),
    [],
  );
  assert.deepEqual(nflBuilderMarkets([game], [snapshot(-60)], now), []);
  assert.deepEqual(
    nflBuilderMarkets([{ ...game, status: "STATUS_POSTPONED" }], [latest], now),
    [],
  );
});

const nhlGame = {
  id: "nhl-game",
  sport: "nhl",
  home: { name: "Ottawa Senators" },
  away: { name: "New Jersey Devils" },
  completed: false,
  start_time_tbd: false,
  start_time: time(90),
  status: "STATUS_SCHEDULED",
};
const nhlMarket = {
  id: "m",
  sport: "nhl",
  game_id: nhlGame.id,
  book: "FanDuel",
  market: "player_points",
  period: "full_game",
  observed_at: time(-5),
  expires_at: time(10),
  price: -110,
  odds: -110,
  player: "Skater A",
  line: 0.5,
  settlement: "skater_stats_excluding_shootout",
  source: { url: "https://fixture.example/nhl" },
};
const hockey = {
  sport: "nhl",
  access: true,
  games: [nhlGame],
  markets: [
    { ...nhlMarket, direction: "Over" },
    { ...nhlMarket, id: "m2", direction: "Under" },
  ],
} as unknown as SportPage;

test("NHL requires membership, matched fresh two-sided props, and a supported market", () => {
  const [row] = nhlBuilderMarkets(hockey, now);
  assert.equal(row.stat, "PTS");
  assert.equal(row.expiresAt, time(10));
  assert.deepEqual(nhlBuilderMarkets({ ...hockey, access: false }, now), []);
  assert.deepEqual(nhlBuilderMarkets(hockey, now + 10 * 60_000), []);
  assert.deepEqual(
    nhlBuilderMarkets({ ...hockey, markets: hockey.markets.slice(0, 1) }, now),
    [],
  );
  const unsupported = hockey.markets.map((m) => ({
    ...m,
    market: "player_shots_on_goal_alternate",
  })) as unknown as SportPage["markets"];
  assert.deepEqual(
    nhlBuilderMarkets({ ...hockey, markets: unsupported }, now),
    [],
  );
});

test("shots on goal requires a fresh unambiguous FanDuel pair", () => {
  const m = hockey.markets.map((row) => ({
    ...row,
    market: "player_shots_on_goal" as const,
    line: 2.5,
  }));
  const [shot] = nhlBuilderMarkets({ ...hockey, markets: m }, now);
  assert.equal(shot.stat, "SOG");
  assert.equal(shot.line, 2.5);
  assert.equal(parseSlip(JSON.stringify([shot]))[0].stat, "SOG");
  assert.equal(saveRequest([shot], now)[0].market, "player_shots_on_goal");
  assert.deepEqual(
    nhlBuilderMarkets(
      { ...hockey, markets: [...m, { ...m[0], id: "duplicate", odds: -130 }] },
      now,
    ),
    [],
  );
  assert.deepEqual(
    nhlBuilderMarkets(
      { ...hockey, markets: [m[0], { ...m[1], line: 3.5 }] },
      now,
    ),
    [],
  );
  assert.deepEqual(
    nhlBuilderMarkets(
      {
        ...hockey,
        markets: [...m, { ...m[0], id: "newest", observed_at: time(-2) }],
      },
      now,
    ),
    [],
  );
  assert.deepEqual(
    nhlBuilderMarkets({ ...hockey, markets: m }, now + 10 * 60000),
    [],
  );
});

test("shared slip restores mixed sports and never submits client prices or expired lines", () => {
  const [nhl] = nhlBuilderMarkets(hockey, now);
  const [nfl] = nflBuilderMarkets([game], [snapshot(-5)], now);
  const nba: SlipLeg = {
    ...nhl,
    sport: undefined,
    expiresAt: undefined,
    key: "nba-game|player_points|1|0.5",
  };
  const slip = toggleLeg(toggleLeg([nba], nhl), nfl);
  assert.equal(
    slip.length,
    3,
    "same name and stat in different sports stays separate",
  );
  assert.equal(parseSlip(JSON.stringify(slip)).length, 3);
  assert.equal(legClosed(nhl, now + 10 * 60_000), true);
  const body = saveRequest(slip, now + 10 * 60_000);
  assert.deepEqual(
    body.map((x) => x.sport),
    [undefined, "nfl"],
  );
  assert.ok(
    body.every((x) => !("price" in x) && !("over" in x) && !("under" in x)),
  );
});

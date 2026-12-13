import test from "node:test";
import assert from "node:assert/strict";
import {
  confirmedPace,
  deskGames,
  deskMarkets,
} from "../src/lib/nba-desk-view";
import type { NbaGame } from "../src/lib/nba-board";
import { latestQuotes } from "../src/lib/nba-slate";
const game = {
  id: "test",
  away_team: "Away",
  home_team: "Home",
  tipoff: "2026-12-14T01:00:00Z",
  season_type: 2,
  status: "STATUS_SCHEDULED",
} as NbaGame;
test("the selected Eastern slate spans UTC midnight and excludes exhibitions", () => {
  const early = { ...game, id: "early", tipoff: "2026-12-13T22:00:00Z" };
  assert.deepEqual(
    deskGames(
      [
        early,
        game,
        { ...game, season_type: 1 },
        { ...game, tipoff: "2026-12-14T05:00:00Z" },
      ],
      game.tipoff,
    ),
    [early, game],
  );
  assert.deepEqual(deskGames([]), []);
});
test("only complete two-sided boxes count toward pace", () => {
  const box = {
    game_id: "test",
    side: "away" as const,
    fga: 90,
    fta: 20,
    oreb: 10,
    tov: 12,
    periods: 4,
  };
  const other = { ...box, side: "home" as const };
  const pace = (pair: (typeof box | typeof other)[]) =>
    confirmedPace(
      new Map([
        ["test", { ...game, nba_game_results: { nba_team_box: pair } }],
      ]),
    );
  assert.equal(pace([box, other])[0].games, 1);
  for (const pair of [
    [box],
    [box, box],
    [box, { ...other, periods: 5 }],
    [box, { ...other, game_id: "other" }],
    [box, { ...other, tov: NaN }],
  ])
    assert.deepEqual(pace(pair), []);
});
test("only paired pregame spread snapshots survive the desk filters", () => {
  const stamp = "2026-12-13T23:00:00Z";
  const now = Date.parse(stamp);
  const quotes = (point: number) =>
    latestQuotes(
      [
        {
          game_id: "test",
          kind: "odds",
          recorded_at: stamp,
          observed_at: stamp,
          payload: {
            market: "spreads",
            book: "FanDuel",
            outcomes: [
              { name: "Away", point: -3, price: -110 },
              { name: "Home", point, price: -110 },
            ],
          },
        },
      ],
      now,
    ).test;
  assert.equal(deskMarkets(game, quotes(3), now)?.spread.length, 2);
  assert.deepEqual(deskMarkets(game, quotes(2), now)?.spread, []);
  assert.equal(deskMarkets(game, quotes(3), Date.parse(game.tipoff)), null);
  assert.equal(
    deskMarkets({ ...game, tipoff_tbd: true }, quotes(3), now),
    null,
  );
  assert.equal(
    deskMarkets({ ...game, status: "STATUS_IN_PROGRESS" }, quotes(3), now),
    null,
  );
});

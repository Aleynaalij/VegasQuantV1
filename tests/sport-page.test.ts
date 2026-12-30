import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  gameMarkets,
  isStale,
  latestMarkets,
  marketLine,
  slateGame,
  sportFace,
  homeMoneylines,
} from "../src/lib/sport-page";
import type { SportMarket, SportPage } from "../src/lib/sport-contract";

const nhl: SportPage = JSON.parse(
  fs.readFileSync("tests/fixtures/sports/nhl/page.json", "utf8"),
);
const ncaab: SportPage = JSON.parse(
  fs.readFileSync("tests/fixtures/sports/ncaab/page.json", "utf8"),
);
const base = nhl.markets[0];
const m = (over: Partial<SportMarket>): SportMarket => ({
  ...base,
  expires_at: "2026-11-02T23:00:00Z",
  ...over,
});
const now = Date.parse("2026-11-01T12:00:00Z");

test("contract games map to the slate shape with game links per sport", () => {
  const g = slateGame(nhl.games[0]);
  assert.equal(g.sport, "nhl");
  assert.equal(g.href, "/nhl/games/sample-a-sample-b");
  assert.equal(g.neutral, false);
  const c = slateGame({ ...ncaab.games[0], neutral_site: true });
  assert.equal(c.neutral, true);
  assert.equal(
    slateGame({ ...nhl.games[0], completed: true }).status,
    "STATUS_FINAL",
  );
});

test("the newest quote per exact selection stays; an expired one is kept but marked stale", () => {
  const rows = latestMarkets([
    m({ id: "old", odds: -120, observed_at: "2026-11-01T10:00:00Z" }),
    m({ id: "new", odds: -105, observed_at: "2026-11-01T11:00:00Z" }),
    m({
      id: "aged",
      side: "home",
      selection: "Sample b",
      observed_at: "2026-11-01T11:29:00Z",
      expires_at: "2026-11-01T11:59:00Z",
    }),
  ]);
  assert.deepEqual(
    rows.map((r) => r.id),
    ["aged", "new"],
  );
  assert.equal(isStale(rows[0], now), true);
  assert.equal(isStale(rows[1], now), false);
});

test("the moneyline face needs both quoted sides", () => {
  assert.equal(sportFace([m({ side: "away" })], now), null);
  const pair = [
    m({ side: "away", odds: -150 }),
    m({ id: "h", side: "home", selection: "Sample b", odds: 130 }),
  ];
  const face = sportFace(pair, now);
  assert.equal(sportFace(pair, Date.parse("2026-11-02T23:00:00Z")), null);
  assert.equal(
    sportFace(
      pair.map((x) => ({ ...x, expires_at: "bad" })),
      now,
    ),
    null,
  );
  assert.equal(
    sportFace(
      pair.map((x) => ({ ...x, observed_at: "2026-11-03T00:00:00Z" })),
      now,
    ),
    null,
  );
  assert.equal(face?.away.price, -150);
  assert.ok(face!.away.probability > 0.5);
});
test("Home keeps sourced older ML snapshots with mandatory age metadata, never revives an older opposing side", () => {
  const rows = [
    m({
      side: "away",
      odds: -150,
      observed_at: "2026-11-01T10:00:00Z",
      expires_at: "2026-11-01T10:30:00Z",
    }),
    m({
      id: "h",
      side: "home",
      selection: "Sample b",
      odds: 130,
      observed_at: "2026-11-01T10:00:00Z",
      expires_at: "2026-11-01T10:30:00Z",
    }),
  ];
  const q = homeMoneylines(rows, now);
  assert.equal(q.faces[base.game_id].away.price, -150);
  assert.equal(q.quoteTimes[base.game_id].stale, true);
  assert.equal(q.quoteTimes[base.game_id].observedAt, rows[0].observed_at);
  assert.equal(
    Object.keys(
      homeMoneylines(
        [
          ...rows,
          {
            ...rows[0],
            id: "new",
            observed_at: "2026-11-01T11:50:00Z",
            expires_at: "2026-11-01T12:20:00Z",
          },
        ],
        now,
      ).faces,
    ).length,
    0,
  );
  assert.equal(
    Object.keys(
      homeMoneylines(
        rows.map((r) => ({ ...r, observed_at: "bad" })),
        now,
      ).faces,
    ).length,
    0,
  );
});

test("each sport shows only its owner-scoped markets, exact lines, with settlement notes", () => {
  const page = {
    sport: "ncaab" as const,
    markets: [
      m({
        id: "s",
        sport: "ncaab",
        market: "spreads",
        selection: "Duke",
        side: "home",
        line: -3.5,
        settlement: "including_overtime",
        settlement_note: "Full game including overtime",
      }),
      m({
        id: "t",
        sport: "ncaab",
        market: "totals",
        selection: "Over",
        direction: "Over",
        line: 141.5,
      }),
      m({
        id: "p",
        sport: "ncaab",
        market: "player_points",
        selection: "A Player",
        player: "A Player",
        direction: "Over",
        line: 18.5,
      }),
    ],
  };
  const groups = gameMarkets(page, base.game_id);
  assert.deepEqual(
    groups.map((g) => g.market),
    ["spreads", "totals"],
  );
  assert.equal(marketLine(groups[1].rows[0]), "Over 141.5");
  assert.equal(marketLine(groups[0].rows[0]), "Duke -3.5");
  assert.deepEqual(groups[0].settlement, ["Full game including overtime"]);
  assert.equal(
    marketLine(
      m({
        market: "player_goal_scorer_anytime",
        direction: "Yes",
        player: "A Skater",
      }),
    ),
    "To score",
  );
  assert.equal(
    marketLine(
      m({
        market: "player_points",
        direction: "Over",
        line: 0.5,
        player: "A Skater",
      }),
    ),
    "Over 0.5",
  );
});

test("injuries come only from provider facts and keep the availability caveat", async () => {
  const { sportInjuries } = await import("../src/lib/sport-page");
  const fact = (payload: Record<string, unknown>) => ({
    id: "f",
    game_id: "g",
    kind: "team_context" as const,
    payload,
    source: nhl.games[0].source,
  });
  const out = sportInjuries(
    [
      fact({ team_id: "x", data: {} }),
      fact({
        injuries: [
          {
            team: { displayName: "Sample b" },
            injuries: [
              { athlete: { displayName: "A Skater" }, status: "Day-To-Day" },
              { athlete: {}, status: "Out" },
            ],
          },
        ],
        availability:
          "Provider-reported only; omissions do not confirm availability",
        goalie_confirmation: "Unknown unless explicitly reported in source",
      }),
    ],
    "g",
  );
  assert.deepEqual(out.lines, [
    { team: "Sample b", player: "A Skater", status: "Day-To-Day" },
  ]);
  assert.equal(out.notes.length, 2);
  assert.deepEqual(sportInjuries([], "g"), { lines: [], notes: [] });
});

test("Home paired price expires at the earlier side and rejects conflicting exact pairs",()=>{
 const rows = [m({side:"away",odds:105,observed_at:"2026-11-01T11:59:00Z",expires_at:"2026-11-01T12:01:00Z"}),m({id:"home",side:"home",selection:"Sample b",odds:-120,observed_at:"2026-11-01T11:59:00Z",expires_at:"2026-11-01T12:02:00Z"})];
 assert.equal(homeMoneylines(rows,now).quoteTimes[base.game_id].expiresAt,rows[0].expires_at);
 assert.equal(homeMoneylines(rows,now+60000).quoteTimes[base.game_id].stale,true);
 assert.equal(Object.keys(homeMoneylines([rows[0],{...rows[1],game_id:"other"}],now).faces).length,0);
 const teams=new Map([[base.game_id,{away:rows[0].selection,home:rows[1].selection}]]);
 assert.equal(Object.keys(homeMoneylines([...rows,{...rows[0],id:"duplicate",odds:115}],now,teams).faces).length,0);
 // Existing desk aging replay remains a display-only last-known snapshot; it is never
 // accepted by Home as a verified current pair when both same-side rows have one timestamp.
 assert.equal(homeMoneylines([...rows,{...rows[0],id:"duplicate",odds:115}],now).faces[base.game_id].away.price,105);
});

test("Home quote side must match the exact scheduled canonical team names", ()=>{
 const away=m({side:"away",selection:"Washington Capitals",odds:105,observed_at:"2026-11-01T11:59:00Z"});
 const home=m({id:"home",side:"home",selection:"Edmonton Oilers",odds:-120,observed_at:away.observed_at});
 const teams=new Map([[away.game_id,{away:"Washington Capitals",home:"Edmonton Oilers"}]]);
 assert.equal(homeMoneylines([away,home],now,teams).faces[away.game_id].away.price,105);
 assert.equal(Object.keys(homeMoneylines([{...away,selection:home.selection},{...home,selection:away.selection}],now,teams).faces).length,0);
 assert.equal(Object.keys(homeMoneylines([away,{...home,selection:"Other team"}],now,teams).faces).length,0);
 assert.equal(Object.keys(homeMoneylines([away,home],now,new Map()).faces).length,0);
});

test("desk prices hold until the game starts, then read as stale (Mike, Dec 29)", async () => {
  const { holdUntilStart } = await import("../src/lib/sport-page");
  const start = "2026-12-29T19:00:00Z";
  const page = holdUntilStart({
    games: [{ id: "g1", start_time: start }] as never,
    markets: [
      m({ game_id: "g1", observed_at: "2026-12-29T14:00:00Z", expires_at: "2026-12-29T14:30:00Z" }),
      m({ id: "orphan", game_id: "missing", expires_at: "2026-12-29T14:30:00Z" }),
    ],
  });
  assert.equal(page.markets[0].expires_at, start);
  assert.equal(page.markets[1].expires_at, "2026-12-29T14:30:00Z");
  assert.equal(isStale(page.markets[0], Date.parse("2026-12-29T18:59:00Z")), false);
  assert.equal(isStale(page.markets[0], Date.parse(start)), true);
});

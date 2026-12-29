import assert from "node:assert/strict";
import test from "node:test";
import {
  board,
  boardPreview, boardScore, boardStatus, boardPregame, boardPriceCurrent,
  leanSide,
  greeting,
  headline,
  heat,
  hotStreaks,
  selectHeadliner,
  playerLineSnapshots,
  tally,
  tickerItems,
  topGaps,
} from "../src/lib/home3";
import type { PropRow } from "../src/lib/nba-props";
import type { LiveGame } from "../src/lib/live-scores";
import type { TonightGame } from "../src/lib/vq-tonight";

const NOW = Date.parse("2026-11-20T00:30:00Z"); // 7:30 PM ET
const tip = (h: number) => new Date(NOW + h * 3600000).toISOString();

function row(p: {
  id: string;
  name?: string;
  market?: "player_points" | "player_rebounds";
  /** Projection minus the line (projGap). */
  gap: number | null;
  fair?: number | null;
  streak?: number;
  stale?: boolean;
  tipIn?: number;
  hits?: number;
}): PropRow {
  return {
    key: `${p.id}|${p.market || "player_points"}`,
    stale: !!p.stale,
    projGap: p.gap,
    fair: p.fair === undefined ? 50 : p.fair,
    streak: p.streak ?? 0,
    estimate: p.gap == null ? null : ({ projection: 20.5 + p.gap } as never),
    trend: {
      player: p.name || `Player ${p.id}`,
      line: 20.5,
      market: p.market || "player_points",
      over: -110,
      under: -110,
    } as never,
    player: { athlete_id: p.id, team: "Team" } as never,
    home: true,
    opponent: "OPP",
    defense: "",
    minutes: 30,
    matchup: null,
    move: null,
    splits: [],
    lateNews: [],
    availability: null,
    game: {
      id: "g",
      tipoff: tip(p.tipIn ?? 1),
      home_abbreviation: "HOM",
      away_abbreviation: "OPP",
      away_team: "",
      home_team: "",
    },
    games: [],
    l5: null,
    l10: p.hits == null ? null : { hits: p.hits, n: 10, pct: p.hits * 10 },
    season: null,
    bestOver: null,
    bestUnder: null,
    books: [],
  } as PropRow;
}

test("greeting follows Eastern time", () => {
  assert.equal(greeting(Date.parse("2026-11-20T14:00:00Z")), "Good morning");
  assert.equal(greeting(Date.parse("2026-11-20T19:00:00Z")), "Good afternoon");
  assert.equal(greeting(NOW), "Good evening");
  assert.equal(greeting(Date.parse("2026-11-20T07:00:00Z")), "Late night");
});

test("lean side flips the numbers for an under lean, gap never negative", () => {
  const over = leanSide(row({ id: "a", gap: 4.2, hits: 7 }));
  assert.equal(over.over, true);
  assert.equal(over.gap, 4.2);
  assert.equal(over.projection, 24.7);
  assert.equal(over.hits, 7);
  const under = leanSide(row({ id: "b", gap: -3.5, hits: 3 }));
  assert.equal(under.over, false);
  assert.equal(under.gap, 3.5);
  assert.equal(under.projection, 17);
  assert.equal(under.hits, 7, "under hits are the misses of the over");
  const none = leanSide(row({ id: "c", gap: null }));
  assert.equal(none.gap, null);
  assert.equal(none.projection, null);
});

test("heat bands are relative to the line", () => {
  assert.deepEqual(
    [null, 0, 1, 2.5, 2.6, 5, 5.2, 9].map((g) => heat(g, 20.5)),
    [0, 0, 1, 1, 2, 2, 3, 3],
  );
  assert.equal(heat(2, 0), 0);
});

test("top gaps: fresh, upcoming, any side, one per player, biggest first", () => {
  const rows = [
    row({ id: "a", gap: 2 }),
    row({ id: "a", market: "player_rebounds", gap: 4 }),
    row({ id: "b", gap: -6 }),
    row({ id: "c", gap: 9, stale: true }),
    row({ id: "d", gap: 8, tipIn: -1 }),
    row({ id: "e", gap: null }),
    row({ id: "f", gap: 0 }),
  ];
  const top = topGaps(rows, NOW);
  assert.deepEqual(
    top.map((r) => r.key),
    ["b|player_points", "a|player_rebounds"],
  );
  assert.equal(topGaps(rows, NOW, 1).length, 1);
});

test("hot streaks: 3+ active, one per player, longest first", () => {
  const rows = [
    row({ id: "a", gap: 1, streak: 4 }),
    row({ id: "a", market: "player_rebounds", gap: 1, streak: -6 }),
    row({ id: "b", gap: 1, streak: 2 }),
    row({ id: "c", gap: 1, streak: 5, tipIn: -2 }),
    row({ id: "d", gap: 1, streak: 3 }),
  ];
  assert.deepEqual(
    hotStreaks(rows, NOW).map((r) => [r.player.athlete_id, r.streak]),
    [
      ["a", -6],
      ["d", 3],
    ],
  );
});

test("headline states form and the projection against the line, never a win chance", () => {
  const h = headline(
    row({
      id: "a",
      name: "Jalen Brunson",
      gap: 4.5,
      hits: 8,
    }),
  );
  assert.ok(h);
  assert.match(
    h.form,
    /Jalen Brunson has gone over 20\.5 points in 8 of his last 10\./,
  );
  assert.equal(h.case, "We project 25 points, 4.5 over the line.");
  assert.doesNotMatch(h.case, /%|edge/);
  const u = headline(row({ id: "b", gap: -3, hits: 3 }));
  assert.ok(u);
  assert.equal(u.case, "We project 17.5 points, 3 under the line.");
  assert.equal(headline(row({ id: "c", gap: null })), null);
});

const game = (
  sport: TonightGame["sport"],
  away: string,
  home: string,
  h: number,
  status: string | null = null,
): TonightGame => ({
  sport,
  id: `${away}-${home}`,
  away,
  home,
  start: tip(h),
  tbd: false,
  status,
  href: "#",
});
const live = (
  away: string,
  home: string,
  h: number,
  state: LiveGame["state"],
): LiveGame => ({
  id: away,
  start: tip(h),
  state,
  detail: state === "in" ? "Q2 5:00" : "Final",
  away: { name: away, abbreviation: away.slice(0, 3), score: 50 },
  home: { name: home, abbreviation: home.slice(0, 3), score: 48 },
});

test("board: live first, upcoming by start, finals last; live scores match by team and time", () => {
  const rows = board(
    [
      game("nba", "Golden State Warriors", "Memphis Grizzlies", 1),
      game("nba", "Boston Celtics", "Denver Nuggets", -1),
      game("ncaab", "Florida", "West Virginia", -4),
      game("nhl", "Dallas Stars", "Vegas Golden Knights", 0.5),
      game("nfl", "Pittsburgh Steelers", "Cleveland Browns", -5, "FINAL"),
    ],
    {
      nba: [live("Boston Celtics", "Denver Nuggets", -1, "in")],
      ncaab: [live("Florida", "West Virginia", -4, "post")],
      nhl: [live("Dallas Stars", "Vegas Golden Knights", 30, "in")],
    },
  );
  assert.deepEqual(
    rows.map((r) => [r.home, r.phase]),
    [
      ["Denver Nuggets", "live"],
      ["Vegas Golden Knights", "upcoming"],
      ["Memphis Grizzlies", "upcoming"],
      ["Cleveland Browns", "final"],
      ["West Virginia", "final"],
    ],
  );
  assert.equal(rows[1].live, null, "a different day's game never matches");
  const t = tally(rows);
  assert.equal(t.games, 5);
  assert.equal(t.live, 1);
  assert.equal(t.bySport.nba, 2);
  assert.deepEqual(
    tickerItems(rows).map((r) => r.phase),
    ["live", "upcoming", "upcoming"],
  );
});

test("board: NHL/college short names match ESPN's full names; postponed games are flagged, not upcoming", () => {
  const rows = board(
    [
      game("nhl", "Stars", "Golden Knights", -1),
      game("ncaab", "Gators", "Mountaineers", 2, "STATUS_POSTPONED"),
      game("nhl", "Kings", "Ducks", 1, "STATUS_CANCELED"),
      game("nba", "Boston Celtics", "Denver Nuggets", 3),
    ],
    {
      nhl: [live("Dallas Stars", "Vegas Golden Knights", -1, "in")],
      ncaab: [],
    },
  );
  assert.deepEqual(
    rows.map((r) => [r.home, r.phase]),
    [
      ["Golden Knights", "live"],
      ["Denver Nuggets", "upcoming"],
      ["Ducks", "off"],
      ["Mountaineers", "off"],
    ],
  );
  assert.equal(rows[0].live?.away.score, 50);
  assert.deepEqual(
    tickerItems(rows).map((r) => r.home),
    ["Golden Knights", "Denver Nuggets"],
    "postponed and cancelled games stay off the next-up ticker",
  );
});

test("board preview: first five games, widened so every live game shows; expanded shows all", () => {
  const rows = (live: number, total: number) =>
    Array.from({ length: total }, (_, i) => ({
      phase: (i < live ? "live" : "upcoming") as "live" | "upcoming",
    }));
  assert.equal(boardPreview(rows(2, 30), false).length, 5);
  assert.equal(boardPreview(rows(7, 30), false).length, 7);
  assert.equal(boardPreview(rows(0, 3), false).length, 3);
  assert.equal(boardPreview(rows(2, 30), true).length, 30);
});

test("Headliner swaps expired props for a fresh prop, then a Game Hub, never an empty slot", () => {
  const matchup = game("nhl", "Stars", "Golden Knights", 1);
  const games = board([matchup], {});
  const first = row({ id: "first", gap: 6 });
  const next = row({ id: "next", gap: 2 });
  const selected = selectHeadliner([first, next], games, NOW);
  assert.equal(selected.kind === "prop" && selected.row.key, first.key);
  const swapped = selectHeadliner(
    [{ ...first, stale: true }, next],
    games,
    NOW,
  );
  assert.equal(swapped.kind === "prop" && swapped.row.key, next.key);
  assert.deepEqual(selectHeadliner([{ ...next, stale: true }], games, NOW), {
    kind: "game",
    matchup: games[0],
  });
  assert.deepEqual(selectHeadliner([next], games, NOW + 3600000), {
    kind: "research",
  });
});

test("Headliner can feature a live game and skips postponed games", () => {
  const games = board(
    [
      game("nba", "A", "B", 1, "STATUS_POSTPONED"),
      game("nhl", "Stars", "Golden Knights", -1),
    ],
    { nhl: [live("Dallas Stars", "Vegas Golden Knights", -1, "in")] },
  );
  assert.equal(selectHeadliner([], games, NOW).kind, "game");
  assert.deepEqual(
    selectHeadliner(
      [],
      games.filter((g) => g.phase === "off"),
      NOW,
    ),
    { kind: "research" },
  );
});

test("last recorded lines keep only dated upcoming markets and the newest per portrait", () => {
  const dated = (
    id: string,
    hours: number,
    market: "player_points" | "player_rebounds" = "player_points",
    tipIn = 1,
  ) => {
    const r = row({ id, gap: null, market, stale: true, tipIn });
    return { ...r, trend: { ...r.trend, observedAt: tip(hours) } };
  };
  const recent = dated("a", -2, "player_rebounds");
  const older = dated("a", -4);
  const other = dated("b", -3);
  const invalid = [
    row({ id: "unknown", gap: 2, stale: true }),
    dated("expired", -25),
    dated("future", 0.1),
    dated("live", -2, "player_points", 0),
    {
      ...dated("invalid", -2),
      game: { ...dated("invalid", -2).game, tipoff: "invalid" },
    },
  ];
  assert.deepEqual(
    playerLineSnapshots([older, other, ...invalid, recent], NOW).map(
      ({ row }) => row.key,
    ),
    [recent.key, other.key],
  );
  const hero = selectHeadliner([older, recent], [], NOW);
  assert.equal(hero.kind === "snapshot" && hero.row.key, recent.key);
  const fresh = row({ id: "fresh", gap: 7 });
  const selected = selectHeadliner([recent, fresh], [], NOW);
  assert.equal(selected.kind === "prop" && selected.row.key, fresh.key);
});

test("Burgundy Headliner keeps fresh and dated player cards ahead of live game scores", () => {
  const matchup = game("nhl", "Stars", "Golden Knights", -1);
  const games = board([matchup], {
    nhl: [live("Dallas Stars", "Vegas Golden Knights", -1, "in")],
  });
  const times = { nhl: NOW };
  const fresh = row({ id: "player", gap: 4 });
  const stale = { ...fresh, stale: true, trend: { ...fresh.trend, observedAt: tip(-2) } };
  assert.equal(selectHeadliner([fresh], games, NOW, times).kind, "prop");
  assert.equal(selectHeadliner([stale], games, NOW, times).kind, "snapshot");
  assert.equal(selectHeadliner([], games, NOW, times).kind, "score");
});

test("College games stay on the board but never fill the Home Headliner", () => {
  const upcoming = board([game("ncaab", "Binghamton", "Delaware St", 1)], {});
  const started = game("ncaab", "Gators", "Mountaineers", -1);
  const collegeLive = board([started], {
    ncaab: [live("Gators", "Mountaineers", -1, "in")],
  });
  assert.equal(collegeLive[0]?.phase, "live");
  assert.equal(upcoming[0]?.phase, "upcoming");
  const collegeFinal = [{ ...collegeLive[0], phase: "final" as const,
    live: live("Gators", "Mountaineers", -1, "post") }];
  for (const rows of [upcoming, collegeLive, collegeFinal]) {
    assert.equal(tally(rows).bySport.ncaab, 1);
    assert.equal(selectHeadliner([], rows, NOW).kind, "research");
    assert.equal(selectHeadliner([], rows, NOW, { ncaab: NOW }).kind, "research");
  }
  const pro = board([game("nhl", "Stars", "Golden Knights", 2)], {})[0];
  assert.deepEqual(selectHeadliner([], [...upcoming, pro], NOW, {}), {
    kind: "game",
    matchup: pro,
  });
});

test("Home board: exact event identity, stored live/final score fallback and no post-start prices", () => {
  const clock = { now: NOW, retrievedAt: { nhl: NOW - 10*60_000 } };
  const nhl = { ...game("nhl","Oilers","Capitals",-1,"STATUS_IN_PROGRESS"), providerId:"401893015", scheduleScore:{away:2,home:2,observedAt:NOW-4*60_000} };
  const wrong = {...live("Oilers","Capitals",-1,"in"),id:"401893999"};
  const old = {...live("Oilers","Capitals",-1,"in"),id:"401893015"};
  const [g] = board([nhl], {nhl:[wrong,old]}, clock);
  assert.equal(g.phase,"live");
  assert.equal(g.live,null);
  assert.equal(boardScore(g,"away"),2);
  assert.equal(boardScore(g,"home"),2);
  assert.match(boardStatus(g,NOW),/In progress · Last reported/);
  assert.equal(boardPregame(g,NOW),false);
  const [final] = board([{...nhl,status:"STATUS_FINAL"}],{nhl:[old]},{now:NOW,retrievedAt:{nhl:NOW}});
  assert.equal(final.phase,"final"); assert.equal(boardScore(final,"away"),2);
  const [current] = board([nhl], {nhl:[wrong,old]}, {now:NOW,retrievedAt:{nhl:NOW}});
  assert.equal(current.live?.id,old.id);
  assert.equal(boardScore(current,"away"),50);
  const [unknown] = board([game("ncaab","A","B",-1,"STATUS_SCHEDULED")],{},clock);
  assert.equal(boardStatus(unknown,NOW),"Status update pending");
  assert.equal(boardPregame(unknown,NOW),false);
  const [future] = board([game("nhl","A","B",1,"STATUS_SCHEDULED")],{},clock);
  assert.equal(boardPregame(future,NOW),true);
  assert.equal(boardPregame({...future,tbd:true},NOW),false);
  assert.equal(boardPregame({...future,status:"STATUS_DELAYED"},NOW),false);
  const [bad] = board([{...nhl,scheduleScore:{away:0,home:0,observedAt:NOW+1000}}],{},clock);
  assert.equal(boardScore(bad,"away"),null);
  assert.equal(boardStatus(bad,NOW),"Score update pending");
});

test("current board price rejects stale, future, wrong status, malformed identity, and final/TBD rows", () => {
  const future = { ...game("nhl","A","B",1,"STATUS_SCHEDULED"), providerId:"123" };
  const [g] = board([future], {});
  const quote = { observed: NOW-1000, expiresAt: NOW+1000 };
  assert.equal(boardPriceCurrent(g,quote,NOW),true);
  assert.equal(boardPriceCurrent(g,quote,NOW+1000),false);
  assert.equal(boardPriceCurrent(g,{...quote,observed:NOW+1},NOW),false);
  assert.equal(boardPriceCurrent(g,{...quote,expiresAt:NaN},NOW),false);
  for (const row of [{...g,tbd:true},{...g,status:"STATUS_UNKNOWN"},{...g,phase:"final" as const},{...g,phase:"live" as const},{...g,providerIdInvalid:true}]) {
    assert.equal(boardPriceCurrent(row,quote,NOW),false);
  }
  const [wrong] = board([{...future,start:new Date(NOW-3600000).toISOString()}],{nhl:[{...live("A","B",-1,"in"),id:"456"}]},{now:NOW,retrievedAt:{nhl:NOW}});
  assert.equal(wrong.live,null);
  const [badIdentity] = board([{...future,providerId:undefined,providerIdInvalid:true}],{nhl:[{...live("A","B",1,"in"),id:"456"}]},{now:NOW,retrievedAt:{nhl:NOW}});
  assert.equal(badIdentity.live,null);
});

test("same provider event cannot reverse the known away/home score; abbreviation alias is accepted", ()=>{
 const original = {...game("nhl","Capitals","Oilers",-1,"STATUS_IN_PROGRESS"),providerId:"123",
  awayName:"Washington Capitals",homeName:"Edmonton Oilers",awayAbbr:"WSH",homeAbbr:"EDM",
  scheduleScore:{away:2,home:1,observedAt:NOW-1000}};
 const fixture={...live("Washington Capitals","Edmonton Oilers",-1,"in"),id:"123",
  away:{name:"Washington Capitals",abbreviation:"WSH",score:2},home:{name:"Edmonton Oilers",abbreviation:"EDM",score:1}};
 const clock={now:NOW,retrievedAt:{nhl:NOW}};
 const [corrupt]=board([original],{nhl:[{...fixture,away:fixture.home,home:fixture.away}]},clock);
 assert.equal(corrupt.live,null); assert.equal(boardScore(corrupt,"away"),2); assert.equal(boardScore(corrupt,"home"),1);
 const [alias]=board([original],{nhl:[{...fixture,away:{...fixture.away,name:"Caps"}}]},clock);
 assert.equal(alias.live?.id,"123");
 const [abbrAlias]=board([original],{nhl:[{...fixture,away:{...fixture.away,abbreviation:"WAS"}}]},clock);
 assert.equal(abbrAlias.live?.id,"123");
 const [contradictory]=board([original],{nhl:[{...fixture,away:{...fixture.away,abbreviation:"EDM"}}]},clock);
 assert.equal(contradictory.live,null);
});

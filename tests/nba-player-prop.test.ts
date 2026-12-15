import assert from "node:assert/strict";
import test from "node:test";
import {
  MIN_SHARED_HITS,
  chartGames,
  consensus,
  correlations,
  edgeRead,
  firstQuarterLine,
  rateOf,
  referenceLine,
  scopeStats,
  seasonAverage,
  statValue,
  trendNote,
  windowGames,
  type ChartGame,
  mainQuote,
  athleteByName,
  quoteAge,
  statForMarket,
} from "../src/lib/nba-player-prop";
import { allBookQuotes } from "../src/lib/nba-research-tab";
import { teammateSplitsBy } from "../src/lib/nba-teammate";
import type {
  BookQuote,
  GameStat,
  PlayerLine,
  PropTrend,
} from "../src/lib/nba-research-tab";

const TEAM = "Denver Nuggets";
const day = (n: number) => new Date(Date.UTC(2026, 10, n, 2)).toISOString();
const g = (
  n: number,
  pts: number,
  reb: number,
  ast: number,
  extra: Partial<GameStat> = {},
): GameStat => ({
  pts,
  reb,
  ast,
  min: 35,
  tpm: 1,
  game: `g${n}`,
  team: TEAM,
  at: day(n),
  opp: n % 3 === 0 ? "SAC" : "PHX",
  home: n % 2 === 0,
  ...extra,
});
const line = (id: string, player: string, games: GameStat[]): PlayerLine =>
  ({ athlete_id: id, player, team: TEAM, position: "C", games }) as PlayerLine;

// Newest first: game 12 down to game 1.
const jokic = line("1", "Nikola Jokic", [
  g(12, 18, 13, 11),
  g(11, 28, 18, 5),
  g(10, 24, 8, 4),
  g(9, 17, 9, 15),
  g(8, 18, 11, 5),
  g(7, 37, 18, 11),
  g(6, 26, 7, 11),
  g(5, 24, 8, 9),
  g(4, 28, 15, 7),
  g(3, 26, 8, 10),
  g(2, 27, 11, 8),
  g(1, 25, 16, 9, { tpm: null }),
]);

test("every stat reads from the box score, and an unrecorded 3s count is left out", () => {
  const first = jokic.games[0];
  assert.equal(statValue(first, "pra"), 42);
  assert.equal(statValue(first, "pr"), 31);
  assert.equal(statValue(first, "pa"), 29);
  assert.equal(statValue(first, "ra"), 24);
  assert.equal(statValue(jokic.games[11], "tpm"), null);
  assert.equal(chartGames(jokic, "tpm", 0.5).length, 11);
  assert.equal(chartGames(jokic, "pts", 23.5).length, 12);
});

test("chart games mark over or under the line, newest first, with rest days", () => {
  const games = chartGames(jokic, "pts", 23.5);
  assert.deepEqual(
    games.slice(0, 3).map((x) => [x.value, x.over]),
    [
      [18, false],
      [28, true],
      [24, true],
    ],
  );
  assert.equal(games[0].rest, 0);
  assert.equal(games[11].rest, null);
});

test("windows: last N, season and tonight's opponent by abbreviation or name", () => {
  const games = chartGames(jokic, "pts", 23.5);
  const opp = { abbr: "SAC", name: "Sacramento Kings" };
  assert.equal(windowGames(games, "l5", opp).length, 5);
  assert.equal(windowGames(games, "l20", opp).length, 12);
  const h2h = windowGames(games, "h2h", opp);
  assert.deepEqual(
    h2h.map((x) => x.game),
    ["g12", "g9", "g6", "g3"],
  );
  assert.equal(
    windowGames(
      games.map((x) => ({
        ...x,
        opp: x.opp === "SAC" ? "Sacramento Kings" : x.opp,
      })),
      "h2h",
      opp,
    ).length,
    4,
  );
  assert.deepEqual(rateOf(windowGames(games, "l5", opp)), {
    hits: 2,
    n: 5,
    pct: 40,
  });
  assert.equal(rateOf([]), null);
});

test("a reference line sits at the half point at or below his average", () => {
  const at = (avg: number[]): ChartGame[] =>
    avg.map((value) => ({ value }) as ChartGame);
  assert.equal(referenceLine(at([6.8])), 6.5);
  assert.equal(referenceLine(at([6, 7])), 6.5);
  assert.equal(referenceLine(at([6.3])), 5.5);
  assert.equal(referenceLine(at([0])), 0.5);
  assert.equal(referenceLine([]), null);
  assert.equal(seasonAverage(at([10, 11])), 10.5);
});

test("the recent trend compares the last five with every earlier game, never a tiny sample", () => {
  const t = trendNote(chartGames(jokic, "pts", 23.5))!;
  assert.equal(t.recentN, 5);
  assert.equal(t.recentAvg, 21);
  assert.equal(t.priorN, 7);
  assert.equal(t.priorAvg, 27.6);
  assert.equal(t.change, -6.6);
  assert.equal(t.recentHits, 2);
  assert.equal(trendNote(chartGames(jokic, "pts", 23.5).slice(0, 9)), null);
});

const quote = (
  book: string,
  over: number | null,
  under: number | null,
  lineAt = 23.5,
  player = "Nikola Jokić",
): BookQuote => ({
  book,
  player,
  market: "player_points",
  line: lineAt,
  over,
  under,
});

test("the market's fair chance averages no-vig across books at the exact line only", () => {
  const c = consensus(
    [
      quote("FanDuel", -115, -105),
      quote("DraftKings", -121, -105),
      quote("BetMGM", -120, null),
      quote("Caesars", -200, 150, 22.5),
      quote("BetRivers", -110, -110, 23.5, "Someone Else"),
    ],
    "Nikola Jokic",
    "player_points",
    23.5,
  )!;
  assert.deepEqual(c, { fair: 52, books: 2 });
  assert.equal(consensus([], "Nikola Jokic", "player_points", 23.5), null);
});

test("hit rate against the market is a gap with its sample, flagged when small", () => {
  const e = edgeRead({ hits: 12, n: 20, pct: 60 }, { fair: 54, books: 3 })!;
  assert.equal(e.gap, 6);
  assert.equal(e.small, false);
  assert.equal(
    edgeRead({ hits: 4, n: 5, pct: 80 }, { fair: 54, books: 3 })!.small,
    true,
  );
  assert.equal(edgeRead(null, { fair: 54, books: 3 }), null);
  assert.equal(edgeRead({ hits: 1, n: 1, pct: 100 }, null), null);
});

const trend = (athlete_id: string, player: string, lineAt: number): PropTrend =>
  ({
    athlete_id,
    player,
    team: TEAM,
    market: "player_points",
    line: lineAt,
  }) as PropTrend;

test("teammate correlations: his record when this player hits, against all shared games", () => {
  // Murray scores big in exactly the games Jokic stays under 23.5 points.
  const murray = line(
    "2",
    "Jamal Murray",
    jokic.games.map((x) => ({ ...x, pts: x.pts > 23.5 ? 15 : 30 })),
  );
  const [c] = correlations(
    jokic,
    "pts",
    23.5,
    [jokic, murray],
    [trend("2", "Jamal Murray", 21.5), trend("1", "Nikola Jokic", 23.5)],
  );
  assert.equal(c.teammate, "Jamal Murray");
  // Jokic cleared 23.5 in 9 of 12; Murray went over 21.5 only in the other 3.
  assert.deepEqual(c.whenHit, { hits: 0, n: 9, pct: 0 });
  assert.deepEqual(c.together, { hits: 3, n: 12, pct: 25 });
  assert.equal(c.lift, -25);
});

test("correlations need enough shared hit games and the same team", () => {
  const traded = line(
    "3",
    "Elsewhere",
    jokic.games.map((x) => ({ ...x, team: "Other Team" })),
  );
  assert.deepEqual(
    correlations(
      jokic,
      "pts",
      23.5,
      [jokic, traded],
      [trend("3", "Elsewhere", 10.5)],
    ),
    [],
  );
  const few = line("4", "Bench", jokic.games.slice(0, 3));
  assert.ok(MIN_SHARED_HITS > 1);
  assert.deepEqual(
    correlations(jokic, "pts", 23.5, [jokic, few], [trend("4", "Bench", 5.5)]),
    [],
  );
});

test("teammate-out splits work for any stat, such as assists", () => {
  const braun = line("5", "Christian Braun", jokic.games.slice(4));
  const [s] = teammateSplitsBy(
    jokic,
    [jokic, braun],
    [{ player: "Christian Braun", team: TEAM, status: "Out", injury: "Ankle" }],
    (x) => statValue(x, "ast"),
    8.5,
  );
  assert.equal(s.teammate, "Christian Braun");
  assert.deepEqual(s.without, { n: 4, hits: 2, avg: 8.8 });
  assert.deepEqual(s.with, { n: 8, hits: 5, avg: 8.8 });
});

test("the 1Q tab reads first quarters only, leaves unrecorded games out and never invents 3s", () => {
  const q = (
    game: string,
    period: number,
    points: number,
    rebounds: number,
    assists: number,
  ) => ({
    game_id: game,
    period,
    points,
    rebounds,
    assists,
  });
  const line = firstQuarterLine(jokic, [
    q("g12", 1, 6, 4, 3),
    q("g12", 2, 9, 3, 2),
    q("g11", 1, 8, 5, 1),
    q("g9", 1, 2, 2, 4),
  ]);
  assert.deepEqual(
    line.games.map((g) => [g.game, g.pts, g.reb, g.ast, g.tpm]),
    [
      ["g12", 6, 4, 3, null],
      ["g11", 8, 5, 1, null],
      ["g9", 2, 2, 4, null],
    ],
  );
  assert.equal(line.gp, 3);
  // Everything downstream works on the quarter numbers: 6, 8 and 2 against 5.5.
  assert.deepEqual(rateOf(chartGames(line, "pts", 5.5)), {
    hits: 2,
    n: 3,
    pct: 67,
  });
  assert.equal(statValue(line.games[0], "pra"), 13);
  assert.equal(chartGames(line, "tpm", 0.5).length, 0);
  assert.equal(firstQuarterLine(jokic, []).games.length, 0);
  assert.ok(!scopeStats("q1").some((s) => s.key === "tpm"));
  assert.ok(scopeStats("game").some((s) => s.key === "tpm"));
});

test("assists, threes and PRA: FanDuel's line first, else the line most books quote", () => {
  const b = (book: string, market: string, line: number) => ({
    book,
    player: "Sample Guard",
    market: market as "player_assists",
    line,
    over: -110,
    under: -110,
  });
  const qs = [
    b("DraftKings", "player_assists", 6.5),
    b("BetMGM", "player_assists", 6.5),
    b("Caesars", "player_assists", 5.5),
    b("FanDuel", "player_threes", 2.5),
    b("BetMGM", "player_threes", 3.5),
  ];
  assert.equal(mainQuote(qs, "sample guard", "player_assists")?.line, 6.5);
  assert.equal(mainQuote(qs, "Sample Guard", "player_assists")?.book, "BetMGM");
  assert.equal(mainQuote(qs, "Sample Guard", "player_threes")?.book, "FanDuel");
  assert.equal(
    mainQuote(qs, "Sample Guard", "player_points_rebounds_assists"),
    null,
  );
  // A tie goes to the lower line.
  assert.equal(
    mainQuote(qs.slice(1), "Sample Guard", "player_assists")?.line,
    5.5,
  );
});

test("extra markets load only when asked for; points and rebounds stay the default", () => {
  const now = Date.parse("2027-01-10T00:00:00Z");
  const snap = (market: string, point: number) => ({
    recorded_at: "2027-01-09T23:50:00Z",
    observed_at: "2027-01-09T23:50:00Z",
    payload: {
      book: "FanDuel",
      market,
      outcomes: [
        { name: "Over", description: "Sample Guard", point, price: -110 },
        { name: "Under", description: "Sample Guard", point, price: -110 },
      ],
    },
  });
  const rows = [snap("player_points", 20.5), snap("player_assists", 6.5)];
  assert.deepEqual(
    allBookQuotes(rows, now).map((q) => q.market),
    ["player_points"],
  );
  assert.deepEqual(
    allBookQuotes(rows, now, 3600000, ["player_assists"]).map((q) => [
      q.market,
      q.line,
    ]),
    [["player_assists", 6.5]],
  );
});

test("a Game Room price card opens the right player and stat, never a guessed identity", () => {
  const OTHER = "Utah Jazz";
  const roster = [
    line("a1", "Synthetic Guard Jr.", []),
    line("a2", "Synthetic Center", []),
    { ...line("b1", "Synthetic Center", []), team: OTHER } as PlayerLine,
    {
      ...line("c1", "Synthetic Forward", []),
      team: "Boston Celtics",
    } as PlayerLine,
  ];
  // Name keys fold case, punctuation and suffixes.
  assert.equal(
    athleteByName(roster, [TEAM, "Phoenix Suns"], "SYNTHETIC GUARD"),
    "a1",
  );
  // The same name on both teams of the game is ambiguous: no player is chosen.
  assert.equal(athleteByName(roster, [TEAM, OTHER], "Synthetic Center"), null);
  // A player outside this game's two teams is never matched.
  assert.equal(athleteByName(roster, [TEAM, OTHER], "Synthetic Forward"), null);
  assert.equal(statForMarket("player_points"), "pts");
  assert.equal(statForMarket("player_threes"), "tpm");
  assert.equal(statForMarket("player_points_rebounds_assists"), "pra");
  assert.equal(statForMarket("h2h"), null);
});

test("a price shows when it was seen and goes stale after 15 minutes", () => {
  const now = Date.parse("2026-12-15T00:30:00Z");
  assert.deepEqual(quoteAge("2026-12-15T00:20:00Z", now), {
    at: Date.parse("2026-12-15T00:20:00Z"),
    fresh: true,
  });
  assert.equal(quoteAge("2026-12-15T00:10:00Z", now)?.fresh, false);
  assert.equal(quoteAge("2026-12-15T01:30:00Z", now)?.fresh, false);
  assert.equal(quoteAge(null, now), null);
  assert.equal(quoteAge("not a time", now), null);
});

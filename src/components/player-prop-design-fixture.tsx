"use client";
import { Shell } from "@/components/ui";
import { PlayerPropView } from "@/components/nba-player-prop";
import {
  propTrends,
  type BookMarket,
  type BookQuote,
  type GameStat,
  type PlayerLine,
  type PropQuote,
} from "@/lib/nba-research-tab";
import type { Slate } from "@/lib/nba-tonight";

// Design review only (/design-preview/player-prop): synthetic players and numbers, not real stats.
const TEAM = "Denver Nuggets";
const OPP = "Sacramento Kings";
const now = Date.parse("2026-12-06T23:30:00Z");
const opps = [
  "PHX",
  "SAC",
  "LAL",
  "MIN",
  "DAL",
  "UTA",
  "POR",
  "SAC",
  "HOU",
  "GSW",
];
const pts = [
  18, 28, 24, 17, 18, 37, 26, 24, 28, 26, 27, 25, 19, 32, 26, 18, 21, 19, 35,
  13,
];
const reb = [
  13, 18, 8, 9, 11, 18, 7, 8, 15, 8, 11, 16, 13, 10, 9, 7, 13, 7, 15, 7,
];
const ast = [
  11, 5, 4, 15, 5, 11, 11, 9, 7, 10, 8, 9, 8, 11, 8, 10, 10, 11, 10, 5,
];
const game = (i: number, stat: Partial<GameStat>): GameStat => ({
  pts: 0,
  reb: 0,
  ast: 0,
  min: 36,
  tpm: (i * 7) % 4,
  game: `syn-${20 - i}`,
  team: TEAM,
  at: new Date(now - (i + 1) * 2 * 86400000).toISOString(),
  opp: opps[i % opps.length],
  home: i % 2 === 0,
  ...stat,
});
const line = (id: string, player: string, games: GameStat[]): PlayerLine => ({
  athlete_id: id,
  player,
  team: TEAM,
  position: id === "syn-1" ? "C" : "G",
  gp: games.length,
  min: 35,
  pts: games.reduce((a, g) => a + g.pts, 0) / games.length,
  reb: games.reduce((a, g) => a + g.reb, 0) / games.length,
  ast: games.reduce((a, g) => a + g.ast, 0) / games.length,
  dd: 0,
  tpm: 1,
  tpa: 3,
  tpaGames: games.length,
  games,
});
const center = line(
  "syn-1",
  "Sample Center",
  pts.map((p, i) => game(i, { pts: p, reb: reb[i], ast: ast[i] })),
);
// The guard scores more on nights the center does not.
const guard = line(
  "syn-2",
  "Sample Guard",
  pts.map((p, i) =>
    game(i, { pts: p > 23.5 ? 17 + (i % 4) : 25 + (i % 5), reb: 4, ast: 6 }),
  ),
);
// The wing is out tonight and missed six of the last games.
const wing = line(
  "syn-3",
  "Sample Wing",
  pts
    .map((_, i) => game(i, { pts: 12, reb: 5, ast: 2 }))
    .filter((_, i) => i < 3 || i > 8),
);
const observedAt = new Date(now - 10 * 60000).toISOString();
const q = (
  book: string,
  player: string,
  market: PropQuote["market"],
  at: number,
  over: number,
  under: number,
): BookQuote => ({ book, player, market, line: at, over, under, observedAt });
const quotes: BookQuote[] = [
  q("FanDuel", "Sample Center", "player_points", 23.5, -115, -105),
  q("DraftKings", "Sample Center", "player_points", 23.5, -121, -105),
  q("BetMGM", "Sample Center", "player_points", 23.5, -120, -110),
  q("Caesars", "Sample Center", "player_points", 23.5, -118, -108),
  q("FanDuel", "Sample Center", "player_rebounds", 11.5, 105, -135),
  q("DraftKings", "Sample Center", "player_rebounds", 11.5, 100, -130),
  q("FanDuel", "Sample Guard", "player_points", 21.5, -110, -110),
];
const lines = [center, guard, wing];
const fanduel = quotes.filter((x) => x.book === "FanDuel");
// Assists, threes and PRA: no FanDuel quote for the center's assists, so the main line is DraftKings'.
const EXTRA: BookQuote<BookMarket>[] = [
  {
    ...q("DraftKings", "Sample Center", "player_points", 9.5, -115, -105),
    market: "player_assists",
  },
  {
    ...q("BetMGM", "Sample Center", "player_points", 9.5, -120, -110),
    market: "player_assists",
  },
  {
    ...q("FanDuel", "Sample Center", "player_points", 45.5, -110, -110),
    market: "player_points_rebounds_assists",
  },
  {
    ...q("FanDuel", "Sample Guard", "player_points", 2.5, 120, -150),
    market: "player_threes",
  },
];

// Synthetic FanDuel points line for the center moving from 22.5 to 23.5 through the day.
const HISTORY = [
  [-14, 22.5, -112, -108],
  [-9, 22.5, -120, 100],
  [-5, 23.5, -105, -115],
  [-1, 23.5, -110, -110],
].map(([h, point, over, under]) => ({
  recorded_at: new Date(now + h * 3600000).toISOString(),
  observed_at: new Date(now + h * 3600000).toISOString(),
  payload: {
    book: "FanDuel",
    market: "player_points",
    outcomes: [
      { name: "Over", description: "Sample Center", point, price: over },
      { name: "Under", description: "Sample Center", point, price: under },
    ],
  },
}));

// Synthetic shot chart: a center who lives at the rim with some mid-range and a few threes.
const SPOTS: [number, number, number][] = [
  [25, 1, 40],
  [23, 3, 18],
  [27, 2, 16],
  [20, 7, 10],
  [30, 9, 8],
  [14, 14, 6],
  [36, 13, 6],
  [25, 17, 7],
  [2, 4, 3],
  [25, 25, 4],
];
const SHOTS = SPOTS.flatMap(([x, y, n], k) =>
  Array.from({ length: n }, (_, i) => ({
    game_id: `syn-${i % 20}`,
    x: Math.max(0, Math.min(50, x + ((i * 7) % 5) - 2)),
    y: Math.max(0, y + ((i * 3) % 3) - 1),
    made: (i + k) % 10 < (y < 4 ? 7 : y < 14 ? 5 : 4),
    three: y >= 23 || (x <= 3 && y < 9),
  })),
);
const COURT = {
  shots: SHOTS,
  onoff: {
    games: 20,
    on: { minutes: 640, net: 6.4 },
    off: { minutes: 330, net: -3.1 },
  },
  // 30 synthetic teams, fastest first: the opponent 4th, the center's team 24th.
  pace: Array.from({ length: 30 }, (_, i) => ({
    team: i === 3 ? OPP : i === 23 ? TEAM : `Sample Team ${i + 1}`,
    games: 20,
    pace: Math.round((104 - i * 0.3) * 10) / 10,
    rank: i + 1,
  })),
};

export const FIXTURE: Slate = {
  games: [
    {
      id: "syn-tonight",
      away_team: OPP,
      home_team: TEAM,
      away_abbreviation: "SAC",
      home_abbreviation: "DEN",
      tipoff_tbd: false,
      tipoff: new Date(now + 90 * 60000).toISOString(),
      season: 2027,
    },
  ],
  lines,
  injuries: new Map([
    [
      TEAM,
      [{ player: "Sample Wing", team: TEAM, status: "Out", injury: "Ankle" }],
    ],
  ]),
  trends: new Map([["syn-tonight", propTrends(fanduel, lines)]]),
  propsAt: observedAt,
  defense: [],
  quotes: new Map([["syn-tonight", quotes]]),
  moves: new Map(),
  extraQuotes: new Map([["syn-tonight", EXTRA]]),
  propRows: new Map([["syn-tonight", HISTORY]]),
  scratches: new Map(),
};

// Synthetic first quarters for the center: roughly a quarter of each game, two games unrecorded.
const QUARTERS = center.games
  .filter((_, i) => i !== 4 && i !== 11)
  .map((g, i) => ({
    game_id: g.game!,
    period: 1,
    points: Math.max(0, Math.round(g.pts * 0.27) + ((i % 3) - 1)),
    rebounds: Math.round(g.reb / 4),
    assists: Math.round(g.ast / 4),
  }));

export default function DesignPlayerProp() {
  return (
    <Shell active="props" sport="nba">
      <PlayerPropView
        slate={FIXTURE}
        gameId="syn-tonight"
        athlete="syn-1"
        quarters={QUARTERS}
        court={COURT}
        now={now}
      />
    </Shell>
  );
}

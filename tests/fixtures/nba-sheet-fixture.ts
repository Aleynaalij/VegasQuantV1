// Synthetic matchup for the NBA cheat sheet tests and previews. Teams and
// players are fictional.
import type { Sheet, SheetGame, Team } from "../../src/lib/nba-matchup-sheet-server";

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const around = (mean: number, spread: number) =>
  Math.max(0, Math.round(mean + (rand() * 2 - 1) * spread));

export const fixtureGame: SheetGame = {
  id: "fixture-game",
  provider_id: "900000001",
  away_team: "Phoenix Suns",
  home_team: "Detroit Pistons",
  away_abbreviation: "PHX",
  home_abbreviation: "DET",
  tipoff: "2026-12-17T00:00:00Z",
  tipoff_tbd: false,
  venue: "Fixture Arena",
  season: 2027,
  season_type: 2,
  status: "STATUS_SCHEDULED",
  away_score: null,
  home_score: null,
};

type Spec = [string, string, number, number, number, number, number];
function team(name: string, code: string, specs: Spec[], pf: number, pa: number): Team {
  const players = specs.map(([n, pos, min, pts, reb, ast, thr]) => {
    const log = Array.from({ length: 20 }, () => ({
      minutes: around(min, 4),
      points: around(pts, pts * 0.45),
      rebounds: around(reb, reb * 0.5),
      assists: around(ast, ast * 0.55),
      threes: around(thr, thr * 0.9 + 0.6),
    }));
    const m = (k: keyof (typeof log)[0]) => log.reduce((a, g) => a + (g[k] ?? 0), 0) / log.length;
    return {
      name: n,
      position: pos,
      games: 20,
      stats: {
        minutes: m("minutes"), points: m("points"), rebounds: m("rebounds"), assists: m("assists"),
        threes: m("threes"), attempts: m("threes") * 2.7, steals: 1, blocks: 0.5, turnovers: 2,
      },
      lastPoints: log.slice(0, 5).map((g) => g.points),
      log,
    };
  });
  const finals = Array.from({ length: 20 }, (_, i) => {
    const points = around(pf, 14), against = around(pa, 14);
    const box = { minutes: 240, points, rebounds: around(44, 6), assists: around(26, 5), threes: around(13, 4), attempts: 36, steals: 8, blocks: 5, turnovers: 14 };
    const allowed = { minutes: 240, points: against, rebounds: around(code === "DET" ? 41 : 47, 6), assists: around(code === "DET" ? 24 : 28, 5), threes: around(code === "DET" ? 11 : 14, 4), attempts: 36, steals: 8, blocks: 5, turnovers: 14 };
    return { opponent: ["LAL", "BOS", "MIA", "NYK", "DAL"][i % 5], points, against, won: points > against, box, allowed, providerId: String(900000100 + i) };
  });
  return { name, code, logo: null, finals, players };
}

const away = team("Phoenix Suns", "PHX", [
  ["Devon Archer", "G", 35, 25, 4, 6, 2.4], ["Miles Brandt", "F", 30, 15, 6, 3, 1.5],
  ["Kai Morrow", "C", 24, 8, 8, 1, 0.1], ["Jordan Gale", "G", 24, 9, 4.5, 3, 1.4],
  ["Dillon Reyes", "F", 28, 17, 4, 2, 2.0], ["Otto Lindqvist", "G", 20, 7, 2, 2, 1.2],
], 112, 113);
const home = team("Detroit Pistons", "DET", [
  ["Ren Oakley", "F", 31, 12, 8.5, 5, 0.3], ["Theo Vance", "G", 33, 17, 4, 5, 2.0],
  ["Ivo Laine", "G", 32, 16, 3, 2.5, 3.2], ["John Calder", "F", 25, 13, 5, 1.2, 1.0],
  ["Bram Ellis", "C", 28, 12, 9, 2, 0], ["Duncan Rowe", "F", 30, 14, 2.5, 2, 2.6],
], 110, 104);

const prop = (market: string, rows: [string, number, number, number][]) => ({
  time: "2026-12-16T23:15:00Z",
  outcomes: rows.flatMap(([d, point, o, u]) => [
    { name: "Over", description: d, price: o, point },
    { name: "Under", description: d, price: u, point },
  ]),
});

export const fixtureSheet: Sheet = {
  game: fixtureGame,
  cutoff: "2026-12-16T23:30:00Z",
  availability: {
    label: "5:30 PM ET REPORT",
    text: "PHX: Ned Pike, Hal Moss out. DET: Cole Hart, Abe Lund out. Questionable: PHX Lou Kemp; DET Bram Ellis.",
    url: "https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-16_05_30PM.pdf",
  },
  teams: [away, home],
  quotes: {
    spreads: { time: "2026-12-16T23:15:00Z", outcomes: [{ name: "Phoenix Suns", price: -110, point: 3.5 }, { name: "Detroit Pistons", price: -110, point: -3.5 }] },
    totals: { time: "2026-12-16T23:15:00Z", outcomes: [{ name: "Over", price: -110, point: 221.5 }, { name: "Under", price: -110, point: 221.5 }] },
    h2h: { time: "2026-12-16T23:15:00Z", outcomes: [{ name: "Phoenix Suns", price: 140 }, { name: "Detroit Pistons", price: -165 }] },
    player_points: prop("player_points", [["Devon Archer", 24.5, -102, -125], ["Miles Brandt", 14.5, 100, -128], ["Theo Vance", 16.5, -113, -113], ["Ivo Laine", 14.5, -113, -113], ["Dillon Reyes", 17.5, -115, -111]]),
    player_rebounds: prop("player_rebounds", [["Ren Oakley", 7.5, -125, -102], ["Kai Morrow", 7.5, -104, -122], ["John Calder", 5.5, 112, -142]]),
    player_assists: prop("player_assists", [["Devon Archer", 4.5, -140, 110], ["John Calder", 1.5, 138, -178]]),
    player_threes: prop("player_threes", [["Ivo Laine", 3.5, 142, -184], ["Duncan Rowe", 2.5, -170, 132]]),
  },
};

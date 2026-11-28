/**
 * Replay for src/lib/nba-availability.ts: every player game this season, projected from the games
 * before it, with and without tonight's absences (a rotation teammate who did not play that game).
 * Prints mean absolute error and bias for points, rebounds and minutes, on all player games and on the
 * ones the adjustment touched, by half of the season. Aggregates only.
 *
 *   node --import tsx scripts/nba-availability/replay.ts box.json [grid]
 * box.json: { games: [{id, tipoff}], rows: nba_player_results rows } (FINAL games of one season).
 */
import { readFileSync } from "node:fs";
import {
  propEstimate,
  projectedMinutes,
  seasonLines,
  nameKey,
  type BoxRow,
  type Market,
} from "../../src/lib/nba-research-tab";
import { availabilityAdjust, type Tune } from "../../src/lib/nba-availability";

type Row = {
  game_id: string;
  athlete_id: string | number;
  player: string;
  team: string;
  played: boolean;
  minutes: number | null;
  points: number | null;
  rebounds: number | null;
  position: string | null;
};
const { games, rows } = JSON.parse(readFileSync(process.argv[2], "utf8")) as {
  games: { id: string; tipoff: string }[];
  rows: Row[];
};
games.sort((a, b) => Date.parse(a.tipoff) - Date.parse(b.tipoff));
const byGame = new Map<string, Row[]>();
for (const r of rows) byGame.set(r.game_id, [...(byGame.get(r.game_id) || []), r]);
const tip = new Map(games.map((g) => [g.id, g.tipoff]));
const box = (r: Row): BoxRow => ({
  athlete_id: String(r.athlete_id),
  player: r.player,
  team: r.team,
  played: r.played && (r.minutes ?? 0) > 0,
  minutes: r.minutes,
  points: r.points,
  rebounds: r.rebounds,
  assists: 0,
  position: r.position,
  game_id: r.game_id,
  tipoff: tip.get(r.game_id)!,
});

type Sample = {
  half: 0 | 1;
  touched: boolean;
  actual: { pts: number; reb: number; min: number };
  base: { pts: number; reb: number; min: number };
  adj: { pts: number; reb: number; min: number };
};

function replay(tune: Partial<Tune>, strict = false): Sample[] {
  const out: Sample[] = [];
  const prior: BoxRow[] = [];
  const mid = Date.parse(games[Math.floor(games.length / 2)].tipoff);
  for (const g of games) {
    const today = byGame.get(g.id) || [];
    const lines = seasonLines(prior);
    for (const team of new Set(today.map((r) => r.team))) {
      const played = new Set(
        today
          .filter((r) => r.team === team && r.played && (r.minutes ?? 0) > 0)
          .map((r) => String(r.athlete_id)),
      );
      const roster = lines.filter((l) => l.team === team);
      const absent = new Set(
        roster
          .filter((l) => !played.has(l.athlete_id))
          .map((l) => nameKey(l.player)),
      );
      // Strict: only rotation players count as out (what an injury report would list); everyone
      // else is assumed available, as the app assumes for players the report does not list.
      const absentRotation = new Set(
        roster
          .filter(
            (l) =>
              !played.has(l.athlete_id) &&
              (projectedMinutes(l.games.filter((x) => x.team === team), null) ?? 0) >= 24,
          )
          .map((l) => nameKey(l.player)),
      );
      for (const r of today) {
        if (r.team !== team || !played.has(String(r.athlete_id))) continue;
        const line = roster.find((l) => l.athlete_id === String(r.athlete_id));
        if (!line) continue;
        const base = projectedMinutes(line.games, null);
        const est = (m: Market, min: number | null) =>
          propEstimate(line.games, m, 0, min)?.projection ?? null;
        const bp = est("player_points", base);
        const br = est("player_rebounds", base);
        if (bp == null || br == null || base == null) continue;
        const a = availabilityAdjust(line, roster, strict ? absentRotation : absent, base, tune)!;
        out.push({
          half: Date.parse(g.tipoff) < mid ? 0 : 1,
          touched: a.out.length > 0,
          actual: { pts: r.points ?? 0, reb: r.rebounds ?? 0, min: r.minutes ?? 0 },
          base: { pts: bp, reb: br, min: base },
          adj: {
            pts: est("player_points", a.minutes)!,
            reb: est("player_rebounds", a.minutes)!,
            min: a.minutes,
          },
        });
      }
    }
    prior.push(...today.map(box));
  }
  return out;
}

const f = (n: number) => n.toFixed(3);
function report(name: string, s: Sample[]) {
  const line = (k: "pts" | "reb" | "min") => {
    const mae = (w: "base" | "adj") =>
      s.reduce((a, x) => a + Math.abs(x.actual[k] - x[w][k]), 0) / s.length;
    const bias = (w: "base" | "adj") =>
      s.reduce((a, x) => a + (x.actual[k] - x[w][k]), 0) / s.length;
    return `${k} MAE ${f(mae("base"))}→${f(mae("adj"))} bias ${f(bias("base"))}→${f(bias("adj"))}`;
  };
  console.log(`${name} n=${s.length} | ${line("pts")} | ${line("reb")} | ${line("min")}`);
}

if (process.argv[3] === "grid") {
  for (const strict of [false, true])
    for (const share of [0.5, 0.75, 1]) {
      const s = replay({ share }, strict).filter((x) => x.touched);
      report(`strict=${strict} share=${share}`, s);
      report(`   gain>=4`, s.filter((x) => x.adj.min - x.base.min >= 4));
      for (const h of [0, 1] as const) report(`   half ${h}`, s.filter((x) => x.half === h));
    }
} else {
  const s = replay({}, true);
  report("all (strict)", s);
  report("touched", s.filter((x) => x.touched));
  for (const h of [0, 1] as const) report(`touched half ${h}`, s.filter((x) => x.touched && x.half === h));
}

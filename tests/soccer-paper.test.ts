import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  chooseRef,
  decide,
  fit,
  missingRegulars,
  parseSummary,
  predict,
  readyToLog,
  settle,
  type ModelMatch,
} from "../supabase/functions/soccer-paper/model";

// Synthetic matches and the backtest's Python outputs on them (tests/fixtures/soccer-model).
const fx = JSON.parse(readFileSync("tests/fixtures/soccer-model/synthetic.json", "utf8"));
const day = (s: string) => Date.parse(s + "T00:00:00Z");
const matches: (ModelMatch & { home_missing: number | null; away_missing: number | null })[] = fx.matches.map(
  (m: any) => ({ ...m, kickoff: day(m.kickoff) }),
);

test("regulars missing matches the backtest's count for every synthetic match", () => {
  for (const m of matches) {
    assert.equal(missingRegulars(matches, m.home, m.kickoff, m.homeXI), m.home_missing, `${m.home} ${m.kickoff}`);
    assert.equal(missingRegulars(matches, m.away, m.kickoff, m.awayXI), m.away_missing, `${m.away} ${m.kickoff}`);
  }
});

test("fitted model reproduces the Python backtest model", () => {
  const miss = new Map(matches.map((m) => [m as ModelMatch, [m.home_missing, m.away_missing] as [number | null, number | null]]));
  const model = fit(matches, day(fx.asof), (m) => miss.get(m)!);
  const n = model.n;
  assert.ok(Math.abs(model.p[2 * n + 2] - fx.expected.lineup[0]) < 1e-4);
  assert.ok(Math.abs(model.p[2 * n + 3] - fx.expected.lineup[1]) < 1e-4);
  for (const e of fx.expected.predictions) {
    const p = predict(model, e.home, e.away, e.home_missing, e.away_missing);
    assert.ok(Math.abs(p.pOver - e.p_over) < 1e-4, `${e.home}-${e.away} pOver ${p.pOver} vs ${e.p_over}`);
    assert.ok(Math.abs(p.lambdaHome - e.lambda_home) < 1e-4);
    assert.ok(Math.abs(p.lambdaAway - e.lambda_away) < 1e-4);
  }
});

test("a call needs a 5% expected return at the reference price", () => {
  // 55% over at +100 returns 10%: over.
  assert.deepEqual(decide(0.55, 100, -120), { pick: "over", edge: 0.10000000000000009 });
  // 52% over at -110 returns -0.7%; under at -110 returns -8.4%: no pick, edge kept for review.
  const none = decide(0.52, -110, -110);
  assert.equal(none.pick, null);
  assert.ok(none.edge! < 0);
  assert.deepEqual(decide(0.5, null, null), { pick: null, edge: null });
  assert.equal(decide(0.35, -150, 130).pick, "under");
});

test("grading: 2.5 never pushes; profit is per 1 unit", () => {
  const win = settle("over", -150, 2, 1);
  assert.equal(win.result, "over");
  assert.ok(Math.abs(win.profit! - 2 / 3) < 1e-12);
  assert.deepEqual(settle("under", 120, 2, 1), { result: "over", profit: -1 });
  const under = settle("under", 120, 1, 1);
  assert.equal(under.result, "under");
  assert.ok(Math.abs(under.profit! - 1.2) < 1e-12);
  assert.deepEqual(settle(null, null, 0, 0), { result: "under", profit: null });
});

test("reference price: FanDuel first, else the tightest market", () => {
  const books = [
    { book: "BetMGM", over: -165, under: 115 },
    { book: "BetRivers", over: -159, under: 125 },
  ];
  assert.equal(chooseRef(books)?.book, "BetRivers");
  assert.equal(chooseRef([...books, { book: "FanDuel", over: -200, under: 150 }])?.book, "FanDuel");
  assert.equal(chooseRef([]), null);
});

test("logging waits for both XIs, or 20 minutes before kickoff", () => {
  const xi = Array.from({ length: 11 }, (_, i) => String(i));
  const k = day("2026-12-12") + 15 * 3600000;
  assert.equal(readyToLog(k, k - 60 * 60000, [], []), false);
  assert.equal(readyToLog(k, k - 60 * 60000, xi, xi), true);
  assert.equal(readyToLog(k, k - 15 * 60000, [], []), true);
  assert.equal(readyToLog(k, k + 60000, xi, xi), false);
});

test("ESPN summary parsing: score, shots, red cards, XIs, and a shot gap", () => {
  const roster = (pre: string) => ({
    roster: [
      ...Array.from({ length: 11 }, (_, i) => ({ starter: true, athlete: { id: `${pre}${i}` } })),
      { starter: false, athlete: { id: `${pre}sub` } },
    ],
  });
  const stats = (shots: string, sot: string, red: string) => [
    { name: "totalShots", displayValue: shots },
    { name: "shotsOnTarget", displayValue: sot },
    { name: "redCards", displayValue: red },
  ];
  const doc = {
    header: {
      competitions: [
        {
          date: "2026-12-12T15:00Z",
          status: { type: { completed: true } },
          competitors: [
            { homeAway: "home", score: "2", team: { displayName: "Team A" } },
            { homeAway: "away", score: "1", team: { displayName: "Team B" } },
          ],
        },
      ],
    },
    boxscore: {
      teams: [
        { team: { displayName: "Team A" }, statistics: stats("14", "5", "0") },
        { team: { displayName: "Team B" }, statistics: stats("9", "3", "1") },
      ],
    },
    rosters: [{ homeAway: "home", ...roster("h") }, { homeAway: "away", ...roster("a") }],
  };
  const m = parseSummary(doc)!;
  assert.equal(m.kickoff, Date.parse("2026-12-12T15:00Z"));
  assert.deepEqual([m.home, m.away, m.hg, m.ag, m.hs, m.as, m.hst, m.ast, m.red, m.completed], ["Team A", "Team B", 2, 1, 14, 9, 5, 3, true, true]);
  assert.equal(m.homeXI.length, 11);
  assert.ok(!m.homeXI.includes("hsub"));
  doc.boxscore.teams[0].statistics = stats("0", "0", "0");
  doc.boxscore.teams[1].statistics = stats("0", "0", "0");
  const gap = parseSummary(doc)!;
  assert.deepEqual([gap.hs, gap.as, gap.hst, gap.ast, gap.red], [null, null, null, null, false]);
  assert.equal(parseSummary({}), null);
});

test("admin record: units, ROI and log loss against the book's no-margin price", async () => {
  const { paperRecord, marketOver } = await import("../src/lib/soccer-paper");
  const base = { line: 2.5, prices: [], lineups_confirmed: true, home_missing: null, away_missing: null, lam_home: 1.5, lam_away: 1.2, logged_at: "", kickoff: "", home: "A", away: "B", ref_book: "BetRivers", graded_at: null, hg: null, ag: null };
  const trades = [
    { ...base, game_id: "1", p_over: 0.6, ref_over: 100, ref_under: -120, pick: "over", edge: 0.2, result: "over", profit: 1 },
    { ...base, game_id: "2", p_over: 0.4, ref_over: -110, ref_under: -110, pick: null, edge: -0.1, result: "over", profit: null },
    { ...base, game_id: "3", p_over: 0.3, ref_over: 120, ref_under: -150, pick: "under", edge: 0.06, result: "over", profit: -1 },
    { ...base, game_id: "4", p_over: 0.6, ref_over: 100, ref_under: -120, pick: "over", edge: 0.2, result: null, profit: null },
  ] as any;
  assert.ok(Math.abs(marketOver({ ref_over: -110, ref_under: -110 })! - 0.5) < 1e-12);
  const r = paperRecord(trades);
  assert.deepEqual([r.logged, r.picks, r.pending, r.wins, r.losses, r.units, r.roi], [4, 3, 1, 1, 1, 0, 0]);
  assert.equal(r.logLoss!.matches, 3);
  assert.ok(Math.abs(r.logLoss!.model - -(Math.log(0.6) + Math.log(0.4) + Math.log(0.3)) / 3) < 1e-12);
});

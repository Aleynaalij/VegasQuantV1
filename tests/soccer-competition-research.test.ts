import { test } from "node:test";
import assert from "node:assert/strict";
import { competitions, type Competition } from "../src/lib/soccer-competitions";
import {
  competitionReport,
  historyBlocks,
} from "../src/lib/competition-research";
import {
  VALIDATION,
  validatedMarkets,
} from "../src/lib/competition-validation";
import { GET } from "../src/app/api/soccer/competition/route";
import type { SportGame } from "../src/lib/sport-contract";

const now = Date.parse("2026-12-13T17:00Z"),
  day = 86400000;
function fixture(league: Competition, i: number) {
  const team = (id: number) => ({
    name: "Club " + id,
    provider_id: String(id),
  });
  return {
    id: league + ":" + (500000 + i),
    provider_id: String(500000 + i),
    sport: "soccer",
    start_time: new Date(now - i * day).toISOString(),
    season: 2026,
    completed: i > 0,
    status: i > 0 ? "STATUS_FULL_TIME" : "STATUS_SCHEDULED",
    home: team((Math.abs(i) % 2) + 1),
    away: team(2 - (Math.abs(i) % 2)),
    home_score: 2,
    away_score: i % 3,
    updated_at: new Date(now).toISOString(),
  } as SportGame;
}
test("every board isolates overlapping team and fixture IDs and honors the current season", () => {
  for (const [league] of competitions.slice(1)) {
    const game = fixture(league, -1);
    const prior = Array.from({ length: 8 }, (_, i) => fixture(league, i + 1));
    const r = competitionReport(
      league,
      game,
      [
        ...prior,
        ...prior,
        fixture("eng.1", 9),
        fixture(league, 0),
        { ...fixture(league, 10), season: 2025 },
        { ...fixture(league, 11), status: "STATUS_FINAL_PEN" },
      ],
      now,
    );
    assert.equal(r.home.overall?.n, 8);
    assert.equal(r.home.recent.length, 5);
    assert.equal(r.meetings.length, 5);
    assert.equal(r.home.venue?.n, 4);
    assert.ok(r.meetings.every((m) => m.id.startsWith(league + ":")));
    assert.equal(r.model, null);
    assert.throws(() =>
      competitionReport(league, fixture("eng.1", -1), prior, now),
    );
  }
});
test("a deep sample can forecast, while stale, incomplete, cup and neutral reads cannot", () => {
  const rows = Array.from({ length: 305 }, (_, i) => fixture("esp.1", i + 1));
  const g = fixture("esp.1", -1);
  const r = competitionReport("esp.1", g, rows, now);
  assert.ok(
    r.model && Math.abs(r.model.p.reduce((s, x) => s + x, 0) - 1) < 1e-8,
  );
  assert.equal(competitionReport("esp.1", g, rows, now, 1).model, null);
  assert.equal(
    competitionReport("esp.1", { ...g, neutral_site: true }, rows, now).model,
    null,
  );
  assert.equal(
    competitionReport("esp.1", g, rows.slice(22), now).reason,
    "Stale results",
  );
  assert.equal(
    competitionReport(
      "eng.fa",
      fixture("eng.fa", -1),
      rows.map((_, i) => fixture("eng.fa", i + 1)),
      now,
    ).model,
    null,
  );
});
test("only markets that beat the league's base rate are published; the rest stay under review", () => {
  const rows = Array.from({ length: 305 }, (_, i) => fixture("esp.1", i + 1));
  const g = fixture("esp.1", -1);
  // La Liga: home/draw/away passed; every goals market was held.
  const r = competitionReport("esp.1", g, rows, now);
  assert.ok(r.model && r.model.p.length === 3 && r.model.h > 0);
  assert.equal(r.model.over, null);
  assert.equal(r.model.over15, null);
  assert.equal(r.model.btts, null);
  const passing = {
    ...VALIDATION,
    leagues: {
      "esp.1": {
        ...VALIDATION.leagues["esp.1"],
        markets: {
          ...VALIDATION.leagues["esp.1"].markets,
          btts: { model: 0.6, base: 0.7, z: 2.5 },
        },
      },
    },
  };
  const stored = rows.map((x) => ({
    ...x,
    stats: { hs: 12, as: 9, hst: 4, ast: 3, red: false },
  }));
  // An existing stats object is not coverage when the four shot inputs are null.
  const nullStats = rows.map((x) => ({
    ...x,
    stats: { hs: null, as: null, hst: null, ast: null, red: false },
  }));
  const missingShots = competitionReport("esp.1", g, nullStats, now, 0, passing);
  assert.equal(missingShots.model?.btts, null);
  assert.equal(missingShots.model?.p.length, 3);
  const cleared = competitionReport("esp.1", g, stored, now, 0, passing);
  assert.equal(typeof cleared.model?.btts, "number");
  assert.equal(cleared.model?.over, null);
  // Until the past year's stats are all stored, a passing goals market is still held.
  const partial = stored.map((x, i) => (i === 3 ? fixture("esp.1", i + 1) : x));
  const waiting = competitionReport("esp.1", g, partial, now, 0, passing);
  assert.equal(waiting.model?.btts, null);
  assert.equal(waiting.model?.p.length, 3);
  // A match older than a year without stats does not hold anything.
  const old = [...stored, fixture("esp.1", 400)];
  assert.equal(typeof competitionReport("esp.1", g, old, now, 0, passing).model?.btts, "number");
  // A league with no passing test, or a test that is too old, publishes nothing.
  for (const table of [
    { ...VALIDATION, leagues: {} },
    { ...passing, checked: "2026-01-01" },
    {
      ...passing,
      leagues: { "esp.1": { ...passing.leagues["esp.1"], n: 150 } },
    },
  ]) {
    const held = competitionReport("esp.1", g, rows, now, 0, table);
    assert.equal(held.model, null);
    assert.equal(held.reason, "Forecast under review for this league");
  }
  assert.deepEqual([...validatedMarkets("uefa.champions", now)], []);
  for (const l of Object.keys(VALIDATION.leagues))
    assert.ok(validatedMarkets(l, Date.parse(VALIDATION.checked)).has("x12"));
});
test("stored team shots change the forecast; missing or malformed stats fall back to goals", () => {
  const rows = Array.from({ length: 305 }, (_, i) => fixture("esp.1", i + 1));
  const g = fixture("esp.1", -1);
  const plain = competitionReport("esp.1", g, rows, now).model!;
  // Club 1 outshoots Club 2 heavily in every match: its attack rating rises with the shot proxy.
  const shots = rows.map((r) => ({
    ...r,
    stats: r.home.provider_id === "1"
      ? { hs: 22, as: 4, hst: 9, ast: 1, red: false }
      : { hs: 4, as: 22, hst: 1, ast: 9, red: false },
  }));
  const withShots = competitionReport("esp.1", g, shots, now).model!;
  assert.notDeepEqual(withShots.p, plain.p);
  // Junk, partial or impossible counts are gaps: the forecast matches the score-only one.
  const junk = [
    { hs: "22", as: 4, hst: 9, ast: 1 },
    { hs: 22, as: 4, hst: null, ast: 1 },
    { hs: 5, as: 4, hst: 9, ast: 1 },
    { hs: 0, as: 0, hst: 0, ast: 0 },
    null,
  ];
  for (const stats of junk) {
    const r = competitionReport("esp.1", g, rows.map((x) => ({ ...x, stats })), now).model!;
    assert.deepEqual(r.p, plain.p);
  }
});
test("cache intervals are bounded, adjacent and deterministic across leap days", () => {
  const blocks = historyBlocks(now);
  assert.equal(blocks.length, 9);
  for (const [i, [from, to]] of blocks.entries()) {
    assert.ok(Date.parse(to) - Date.parse(from) <= 123 * day);
    if (i) assert.equal(Date.parse(to) + day, Date.parse(blocks[i - 1][0]));
  }
});
test("reject unregistered leagues, EPL substitution, arbitrary dates and malformed events before any provider call", async () => {
  for (const q of [
    "league=eng.1",
    "league=../../",
    "league=esp.1&date=2001-01-01",
    "league=esp.1&event=bad",
  ]) {
    const res = await GET(new Request("https://example.org/?" + q));
    assert.equal(res.status, 400);
    assert.match(res.headers.get("cache-control")!, /private, no-store/);
  }
});

test("competition cache keys use the league, even for identical dates and provider team IDs", async () => {
  const { readDay } = await import("../src/lib/soccer-scoreboard");
  const urls = new Set<string>();
  for (const [league] of competitions.slice(1)) {
    await readDay(league, "2026-12-13", async (url) => {
      urls.add(String(url));
      assert.ok(
        String(url).endsWith(
          "/" + league + "/scoreboard?dates=20261213&limit=1000",
        ),
      );
      return Response.json({ leagues: [{ slug: league }], events: [] });
    });
  }
  assert.equal(urls.size, 14);
  await assert.rejects(
    readDay("esp.1", "2026-12-13", async () =>
      Response.json({ leagues: [{ slug: "eng.1" }], events: [] }),
    ),
  );
});

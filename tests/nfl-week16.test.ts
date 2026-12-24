import test from "node:test";
import assert from "node:assert/strict";
import { reports, week16Release } from "../src/lib/nfl-report-batch";
import {
  needsReports,
  reportWeek,
  week15Games,
  week16Games,
} from "../src/lib/nfl-report-games";
import identities from "../src/lib/nfl-portraits.json";

const now = Date.parse(week16Release.checked);
const rows = reports(now);
const portraits = identities.portraits as Record<string, string>;

test("Week 16 • opens when Week 15 closes and ends after Monday night", () => {
  assert.equal(reportWeek(now - 1), 15);
  assert.equal(reportWeek(now), 16);
  const late = reports(Date.parse("2026-12-29T23:59:59-05:00"));
  assert.deepEqual(
    late.filter((r) => r.milestone),
    rows,
  );
  assert.equal(late.length, 61);
  assert.deepEqual(reports(Date.parse(week16Release.expires)), []);
  assert.ok(!needsReports(week15Games.DETMIN, now));
  assert.ok(needsReports(week16Games.NYGDET, now));
});

test("Week 16 • every row is a sourced season milestone with a live baseline", () => {
  assert.equal(rows.length, 33);
  assert.equal(new Set(rows.map((r) => r.id)).size, 33);
  assert.equal(new Set(rows.map((r) => r.player)).size, 22);
  // KC and NE were not final through Week 15 at review time.
  assert.ok(rows.every((r) => !["KC", "NE"].includes(r.team)));
  for (const row of rows) {
    assert.ok(row.milestone, row.id);
    assert.match(row.milestone!, /^.+ \(\d{4}\)$/);
    assert.equal(row.threshold - row.value >= 1, true);
    assert.equal(row.throughWeek, 15);
    assert.equal(row.publisher, "Action Network");
    assert.match(row.url, /^https:\/\/www\.actionnetwork\.com\//);
    const b = row.baseline!;
    assert.ok(b, row.id);
    assert.equal(b.athlete, portraits[row.player.toLowerCase()]);
    assert.equal(b.week, 16);
    assert.equal(b.throughWeek, 15);
    assert.ok(needsReports(b.game, now));
    assert.ok(b.slug.endsWith("-2026-2-16"));
    assert.ok(b.slug.split("-").includes(row.team.toLowerCase()));
    assert.ok(b.before < b.start);
  }
  const jsn = rows.filter((r) => r.player === "Jaxon Smith-Njigba");
  assert.deepEqual(
    jsn.map((r) => [r.metric, r.value, r.threshold, r.milestone]),
    [
      ["receptions", 100, 101, "Tyler Lockett (2020)"],
      ["receivingYards", 1613, 1636, "Torry Holt (2000)"],
      ["receivingTouchdowns", 15, 16, "Dwayne Bowe (2010)"],
    ],
  );
});
test("Week 16 • Allen, Lawrence and Gibbs milestones from ESPN Week 15 totals", () => {
  const find = (player: string, metric: string) =>
    rows.find((r) => r.player === player && r.metric === metric)!;
  for (const [player, metric, threshold, value, milestone] of [
    ["Josh Allen", "passingTouchdowns", 26, 24, "Josh Allen (2025)"],
    ["Trevor Lawrence", "passingTouchdowns", 24, 23, "Blake Bortles (2016)"],
    ["Jahmyr Gibbs", "rushingTouchdowns", 21, 19, "Larry Johnson (2005)"],
  ] as const) {
    const r = find(player, metric);
    assert.equal(r.threshold, threshold);
    assert.equal(r.value, value);
    assert.equal(r.milestone, milestone);
    assert.equal(r.baseline?.value, value);
    assert.equal(r.throughWeek, 15);
  }
});

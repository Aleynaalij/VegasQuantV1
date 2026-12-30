import test from "node:test";
import assert from "node:assert/strict";
import { reports, week17Release } from "../src/lib/nfl-report-batch";
import {
  week17Games,
  reportWeek,
  needsReports,
} from "../src/lib/nfl-report-games";
import { belongs, counter } from "../src/lib/nfl-counter";
import { deskEvents } from "../src/lib/nfl-desk-box";
import identities from "../src/lib/nfl-portraits.json";

// December 30 read-only schedule snapshot. Kickoffs are UTC.
const games = [
  [
    "BALCIN",
    "03614a03-4e11-45a4-9f0f-8c20f40aeb71",
    "401873156",
    "bal-cin-2026-2-17",
    "2027-01-01T01:15:00.000Z",
    "Baltimore Ravens",
    "Cincinnati Bengals",
  ],
  [
    "WSHJAX",
    "d3bc210c-8fc8-4e90-b714-4f58efaf07fa",
    "401873160",
    "wsh-jax-2026-2-17",
    "2027-01-02T21:30:00.000Z",
    "Washington Commanders",
    "Jacksonville Jaguars",
  ],
  [
    "KCLAC",
    "e4c1e34c-413c-4f0c-80bc-6590b4298942",
    "401873158",
    "kc-lac-2026-2-17",
    "2027-01-03T01:00:00.000Z",
    "Kansas City Chiefs",
    "Los Angeles Chargers",
  ],
  [
    "LARTB",
    "32124912-5c6c-4df6-90cd-bfe5ae3ce608",
    "401873159",
    "lar-tb-2026-2-17",
    "2027-01-03T18:00:00.000Z",
    "Los Angeles Rams",
    "Tampa Bay Buccaneers",
  ],
  [
    "BUFMIA",
    "e7e4bde1-0212-4f19-8228-b4fc6fd7790f",
    "401873161",
    "buf-mia-2026-2-17",
    "2027-01-03T18:00:00.000Z",
    "Buffalo Bills",
    "Miami Dolphins",
  ],
  [
    "INDCLE",
    "a2ac6121-dd12-4129-b0cc-c39ba216e782",
    "401873162",
    "ind-cle-2026-2-17",
    "2027-01-03T18:00:00.000Z",
    "Indianapolis Colts",
    "Cleveland Browns",
  ],
  [
    "MINNYJ",
    "1ef28048-cf5f-4cc0-b2f2-f9b9f0838015",
    "401873163",
    "min-nyj-2026-2-17",
    "2027-01-03T18:00:00.000Z",
    "Minnesota Vikings",
    "New York Jets",
  ],
  [
    "NOATL",
    "e4ae3f36-dbbb-452c-83f6-9bcad0ee5e07",
    "401873164",
    "no-atl-2026-2-17",
    "2027-01-03T18:00:00.000Z",
    "New Orleans Saints",
    "Atlanta Falcons",
  ],
  [
    "NYGDAL",
    "2f0d8a0b-de27-436e-a28a-e10c43812a25",
    "401873165",
    "nyg-dal-2026-2-17",
    "2027-01-03T18:00:00.000Z",
    "New York Giants",
    "Dallas Cowboys",
  ],
  [
    "PITTEN",
    "11cbd12c-92f6-456d-9af2-67a530e56a95",
    "401873166",
    "pit-ten-2026-2-17",
    "2027-01-03T18:00:00.000Z",
    "Pittsburgh Steelers",
    "Tennessee Titans",
  ],
  [
    "SEACAR",
    "3b113670-7557-4798-9ee5-753c1cf4fac4",
    "401873167",
    "sea-car-2026-2-17",
    "2027-01-03T18:00:00.000Z",
    "Seattle Seahawks",
    "Carolina Panthers",
  ],
  [
    "LVARI",
    "a9a2a60f-1865-4b3a-b34e-8f3baf83c3aa",
    "401873168",
    "lv-ari-2026-2-17",
    "2027-01-03T21:05:00.000Z",
    "Las Vegas Raiders",
    "Arizona Cardinals",
  ],
  [
    "DETCHI",
    "872d90c8-b1fc-487c-a4d2-aac06e40bdc7",
    "401873169",
    "det-chi-2026-2-17",
    "2027-01-03T21:25:00.000Z",
    "Detroit Lions",
    "Chicago Bears",
  ],
  [
    "PHISF",
    "b4cf4bdd-dcb3-406d-917e-f892aeb06654",
    "401873170",
    "phi-sf-2026-2-17",
    "2027-01-03T21:25:00.000Z",
    "Philadelphia Eagles",
    "San Francisco 49ers",
  ],
  [
    "DENNE",
    "5c0499ef-eaa5-4684-bb71-83fb0c211e60",
    "401873157",
    "den-ne-2026-2-17",
    "2027-01-04T01:20:00.000Z",
    "Denver Broncos",
    "New England Patriots",
  ],
  [
    "HOUGB",
    "ef020e61-4bfc-43a4-8f3a-b2e5b9da8a7c",
    "401873171",
    "hou-gb-2026-2-17",
    "2027-01-05T01:15:00.000Z",
    "Houston Texans",
    "Green Bay Packers",
  ],
] as const;
const open = Date.parse(week17Release.checked);
const end = Date.parse("2027-01-06T12:00Z");
const rows = reports(open);
test("Week 17 uses the 2026 season in January and expires at 7am Eastern", () => {
  assert.deepEqual(reports(open - 1), []);
  assert.equal(reportWeek(Date.parse("2027-01-05T01:15Z")), 17);
  assert.deepEqual(reports(end - 1), rows);
  assert.deepEqual(reports(end), []);
  assert.equal(needsReports(week17Games.HOUGB, end), false);
  assert.equal(new Set(games.map((g) => g[2])).size, 16);
  for (const [key, id] of games) {
    assert.equal(week17Games[key], id);
    assert.ok(needsReports(id, open));
  }
});
test("Week 17 binds the right player, season, matchup, kickoff and event", () => {
  assert.equal(rows.length, 31);
  assert.equal(new Set(rows.map((r) => r.id)).size, 31);
  assert.equal(
    new Set(rows.map((r) => [r.player, r.metric, r.threshold].join("/"))).size,
    31,
  );
  for (const r of rows) {
    const ref = r.baseline ?? r.settled!;
    const [, id, event, slug, start, away, home] = games.find(
      (g) => g[1] === ref.game,
    )!;
    assert.ok(belongs(ref, { id, away, home, start }));
    assert.equal(r.throughWeek, 16);
    assert.equal(r.checked, open);
    assert.equal(r.url, week17Release.url);
    assert.match(r.source, /^https:\/\/www\.nfl\.com\/players\//);
    if (r.team !== "TEN")
      assert.equal(
        r.athlete,
        (identities.portraits as Record<string, string>)[
          r.player.toLowerCase()
        ],
      );
    if (r.baseline) {
      const b = r.baseline;
      assert.deepEqual(
        [
          b.athlete,
          b.team,
          b.season,
          b.week,
          b.event,
          b.slug,
          b.start,
          b.value,
        ],
        [r.athlete, r.team, 2026, 17, event, slug, Date.parse(start), r.value],
      );
      assert.ok(b.before < b.start);
    }
  }
});
test("Reconcile all prior targets, except the eliminated Dallas alternatives", () => {
  const old = reports(Date.parse("2026-12-29T18:00Z")).filter(
    (x) => !x.milestone,
  );
  assert.equal(old.length, 28);
  const matching = old.map((x) =>
    rows.find(
      (y) =>
        x.player === y.player &&
        x.metric === y.metric &&
        x.threshold === y.threshold,
    ),
  );
  assert.deepEqual(
    matching.map((r) => r?.value),
    [
      51,
      1245,
      76,
      11,
      10,
      879,
      80,
      undefined,
      undefined,
      9.5,
      67,
      658,
      749,
      89,
      724,
      1418,
      1431,
      963,
      5,
      29,
      427,
      42,
      5,
      724,
      1333,
      749,
      658,
      67,
    ],
  );
  assert.ok(!rows.some((r) => r.team === "DAL"));
  assert.ok(
    rows
      .filter((r) => ["IND", "ARI"].includes(r.team))
      .every((r) => r.condition?.includes("eliminated")),
  );
  const cleared = rows.filter((r) => r.value >= r.threshold);
  assert.equal(cleared.length, 14);
  assert.ok(
    cleared.every((r) => !r.baseline && r.condition?.startsWith("Reached Dec")),
  );
  assert.deepEqual(deskEvents(cleared, end - 1), []);
  const martin = rows.find((x) => x.team === "TEN")!;
  assert.equal(martin.baseline, null);
  assert.match(martin.condition!, /Dec 27/);
  assert.equal(rows.filter((x) => x.baseline).length, 16);
});
test("A single rushing yard clears the Arizona tier once, subject to final correction", () => {
  const b = rows.find(
    (x) => x.team === "ARI" && x.threshold === 750,
  )!.baseline!;
  const credit = { team: "ARI", player: b.athlete, stats: { rushingYards: 1 } };
  const box = {
    season: 2026,
    event: b.event,
    start: b.start,
    observed: b.start + 1000,
    phase: "post" as const,
    teams: ["LV", "ARI"],
    credits: [credit],
  };
  for (const bad of [
    { ...box, event: "401873151" },
    { ...box, season: 2027 },
    { ...box, credits: [credit, credit] },
    { ...box, credits: [{ ...credit, player: "3046439" }] },
  ])
    assert.equal(counter(b, bad, undefined, box.observed).current, null);
  const final = counter(b, box, undefined, box.observed);
  assert.equal(final.current, 750);
  assert.equal(counter(b, box, final.last, box.observed).current, 750);
  box.observed++;
  credit.stats.rushingYards = 0;
  assert.equal(counter(b, box, final.last, box.observed).current, 749);
});

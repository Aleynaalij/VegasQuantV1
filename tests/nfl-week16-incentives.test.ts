import test from "node:test";
import assert from "node:assert/strict";
import {
  reports,
  incentiveReview16,
  week16Release,
} from "../src/lib/nfl-report-batch";
import { week16Games, reportWeek } from "../src/lib/nfl-report-games";
import { counter, belongs } from "../src/lib/nfl-counter";
import { deskEvents } from "../src/lib/nfl-desk-box";
import identities from "../src/lib/nfl-portraits.json";

// Public schedule fields from the read-only Dec 23 Week 16 comparison.
const games = [
  [
    "hou-phi-2026-2-16",
    "81eb5122-fa19-4e8d-8f49-f967c66ad3a0",
    "401873140",
    "2026-12-25T01:15:00.000Z",
    "Houston Texans",
    "Philadelphia Eagles",
  ],
  [
    "gb-chi-2026-2-16",
    "2ec8584a-c7ec-4764-a200-6a88c85b2116",
    "401873141",
    "2026-12-25T18:00:00.000Z",
    "Green Bay Packers",
    "Chicago Bears",
  ],
  [
    "buf-den-2026-2-16",
    "44b206e2-b8e1-412b-b8cb-4ed1f22ac1bf",
    "401873142",
    "2026-12-25T21:30:00.000Z",
    "Buffalo Bills",
    "Denver Broncos",
  ],
  [
    "lar-sea-2026-2-16",
    "9b49a6fb-d05f-4e8c-a9c9-87b865f6eba9",
    "401873143",
    "2026-12-26T01:15:00.000Z",
    "Los Angeles Rams",
    "Seattle Seahawks",
  ],
  [
    "cin-ind-2026-2-16",
    "d8e3108f-bdc9-4e07-a687-4951ffce21c8",
    "401873145",
    "2026-12-26T21:30:00.000Z",
    "Cincinnati Bengals",
    "Indianapolis Colts",
  ],
  [
    "wsh-min-2026-2-16",
    "d3e94edf-d469-4f5e-99e5-9987337c5b9b",
    "401873147",
    "2026-12-27T01:00:00.000Z",
    "Washington Commanders",
    "Minnesota Vikings",
  ],
  [
    "tb-atl-2026-2-16",
    "c69fea14-ea80-4fad-8901-588a1d2acbfc",
    "401873146",
    "2026-12-27T18:00:00.000Z",
    "Tampa Bay Buccaneers",
    "Atlanta Falcons",
  ],
  [
    "car-pit-2026-2-16",
    "a2ac1b0e-989e-47a3-81fe-bda1e6d677e7",
    "401873144",
    "2026-12-27T18:00:00.000Z",
    "Carolina Panthers",
    "Pittsburgh Steelers",
  ],
  [
    "lac-mia-2026-2-16",
    "fa69c0c2-7d65-40ed-8662-d008bdb7e411",
    "401873150",
    "2026-12-27T18:00:00.000Z",
    "Los Angeles Chargers",
    "Miami Dolphins",
  ],
  [
    "ari-no-2026-2-16",
    "eead7d9b-6d9f-4da1-b85e-e3f334197f3d",
    "401873148",
    "2026-12-27T18:00:00.000Z",
    "Arizona Cardinals",
    "New Orleans Saints",
  ],
  [
    "ne-nyj-2026-2-16",
    "61540d6c-f8d0-4e74-9286-4c83b9e2d3f8",
    "401873151",
    "2026-12-27T18:00:00.000Z",
    "New England Patriots",
    "New York Jets",
  ],
  [
    "cle-bal-2026-2-16",
    "6312b2eb-2a01-4216-b064-f0639480f574",
    "401873149",
    "2026-12-27T18:00:00.000Z",
    "Cleveland Browns",
    "Baltimore Ravens",
  ],
  [
    "ten-lv-2026-2-16",
    "8627fc2d-49b7-42fc-a117-43330fa7fbec",
    "401873152",
    "2026-12-27T21:05:00.000Z",
    "Tennessee Titans",
    "Las Vegas Raiders",
  ],
  [
    "sf-kc-2026-2-16",
    "ecf04077-5220-451b-94ea-dec42fc72692",
    "401873153",
    "2026-12-27T21:25:00.000Z",
    "San Francisco 49ers",
    "Kansas City Chiefs",
  ],
  [
    "jax-dal-2026-2-16",
    "6fe8eb20-e77c-4c6c-bd77-c7f019de3884",
    "401873154",
    "2026-12-28T01:20:00.000Z",
    "Jacksonville Jaguars",
    "Dallas Cowboys",
  ],
  [
    "nyg-det-2026-2-16",
    "5846f793-488d-41e0-86ac-1398b1918465",
    "401873155",
    "2026-12-29T01:15:00.000Z",
    "New York Giants",
    "Detroit Lions",
  ],
];
const rows = reports(incentiveReview16);
const targets = rows.filter((r) => !r.milestone);
test("Week 16 · milestones unchanged, no backdating or duplicate thresholds, 7am ET cutoff", () => {
  assert.deepEqual(
    rows.filter((r) => r.milestone),
    reports(incentiveReview16 - 1),
  );
  assert.equal(new Set(rows.map((r) => r.id)).size, 58);
  assert.equal(
    new Set(rows.map((r) => [r.player, r.metric, r.threshold].join("/"))).size,
    58,
  );
  assert.equal(new Set(targets.map((r) => r.player)).size, 14);
  assert.equal(targets.length, 28);
  assert.equal(week16Release.expires, "2026-12-30T12:00:00Z");
  assert.deepEqual(reports(Date.parse(week16Release.expires) - 1), rows);
  assert.notEqual(reportWeek(Date.parse(week16Release.expires)), 16);
});
test("Week 16 · team, kickoff, event, room, player and week all agree", () => {
  assert.deepEqual(
    Object.values(week16Games).sort(),
    games.map((g) => g[1]).sort(),
  );
  for (const r of targets) {
    const at = r.baseline ?? r.settled!;
    const [slug, id, event, start, away, home] = games.find(
      (g) => g[1] === at.game,
    )!;
    assert.ok(belongs(at, { id, start, away, home }));
    assert.equal(at.start, Date.parse(start));
    assert.equal(r.throughWeek, 15);
    assert.equal(r.checked, incentiveReview16);
    assert.ok(r.checked < at.start);
    assert.match(r.source, /^https:\/\/www\.nfl\.com\/players\//);
    assert.equal(r.url, week16Release.url);
    if (r.athlete)
      assert.equal(
        r.athlete,
        (identities.portraits as Record<string, string>)[
          r.player.toLowerCase()
        ],
      );
    if (r.baseline) {
      assert.equal(r.baseline.event, event);
      assert.equal(r.baseline.slug, slug);
      assert.equal(r.baseline.week, 16);
      assert.equal(r.baseline.value, r.value);
      assert.equal(r.baseline.athlete, r.athlete);
    }
  }
});
test("Week 15 · all prior thresholds reconciled, five frozen, Martin snapshot, Dallas qualifier", () => {
  const prior = reports(Date.parse("2026-12-19T21:45Z"));
  const closed = targets.filter((r) => r.value >= r.threshold);
  assert.equal(closed.length, 5);
  assert.ok(
    closed.every(
      (r) => r.baseline === null && r.condition?.includes("Reached Dec"),
    ),
  );
  assert.deepEqual(deskEvents(closed, Date.parse("2026-12-29T05:00Z")), []);
  const values = prior.map(
    (p) =>
      targets.find(
        (r) =>
          r.player === p.player &&
          r.threshold === p.threshold &&
          p.metric === r.metric,
      )?.value,
  );
  assert.deepEqual(values, [611, 9, 1188, 1254, 9.5, 678, 542, 604, 61, 49]);
  assert.equal(targets.find((r) => r.team === "TEN")!.baseline, null);
  assert.equal(
    targets.filter((r) => r.team === "DAL" && r.condition?.includes("playoffs"))
      .length,
    2,
  );
  assert.equal(targets.filter((r) => r.baseline).length, 22);
});
test("Week 16 · a corrected final reverses a crossing and wrong events never count", () => {
  const b = targets.find((r) => r.team === "NE")!.baseline!;
  const box = {
    event: b.event,
    season: 2026,
    start: b.start,
    observed: b.start + 1000,
    phase: "post" as const,
    teams: ["NE", "NYJ"],
    credits: [{ team: "NE", player: b.athlete, stats: { receptions: 1 } }],
  };
  assert.equal(
    counter(b, { ...box, event: "401873139" }, undefined, box.observed).current,
    null,
  );
  const hit = counter(b, box, undefined, box.observed);
  assert.equal(hit.current, 50);
  assert.equal(counter(b, box, hit.last, box.observed).current, 50);
  box.observed++;
  box.credits[0].stats.receptions = 0;
  assert.equal(counter(b, box, hit.last, box.observed).current, 49);
});
test("Week 16 · scrimmage yards and total TDs sum the rushing and receiving rows", () => {
  const pick = (player: string, metric: string) =>
    targets.find((r) => r.player === player && r.metric === metric)!;
  const walker = pick("Kenneth Walker III", "scrimmageYards").baseline!;
  const hock = pick("T.J. Hockenson", "totalTouchdowns").baseline!;
  assert.equal(walker.threshold - walker.value, 13);
  assert.equal(pick("Jonathan Taylor", "scrimmageYards").value, 1366);
  assert.equal(hock.threshold - hock.value, 1);
  const box = {
    event: walker.event,
    season: 2026,
    start: walker.start,
    observed: walker.start + 1000,
    phase: "in" as const,
    teams: ["SF", "KC"],
    credits: [
      {
        team: "KC",
        player: walker.athlete,
        stats: { rushingYards: 9, rushingTouchdowns: 0 },
      },
      {
        team: "KC",
        player: walker.athlete,
        stats: { receptions: 1, receivingYards: 4, receivingTouchdowns: 0 },
      },
    ],
  };
  assert.equal(counter(walker, box, undefined, box.observed).current, 1350);
  // A rushing-only line still counts: ESPN omits empty receiving rows.
  const rushOnly = { ...box, credits: box.credits.slice(0, 1) };
  assert.equal(
    counter(walker, rushOnly, undefined, box.observed).current,
    1346,
  );
  // Two rushing rows for one athlete are ambiguous, so nothing counts.
  const doubled = { ...box, credits: [box.credits[0], ...box.credits] };
  assert.equal(counter(walker, doubled, undefined, box.observed).current, null);
  // A receiving row whose yards could not be read is unknown, not zero.
  const garbled = {
    ...box,
    credits: [
      box.credits[0],
      {
        team: "KC",
        player: walker.athlete,
        stats: { receptions: 1, receivingTouchdowns: 0 },
      },
    ],
  };
  assert.equal(counter(walker, garbled, undefined, box.observed).current, null);
  const blank = {
    ...box,
    credits: [box.credits[0], { team: "KC", player: walker.athlete, stats: {} }],
  };
  assert.equal(counter(walker, blank, undefined, box.observed).current, null);
  // An earlier complete reading is kept rather than overwritten.
  const good = counter(walker, box, undefined, box.observed);
  const later = { ...garbled, observed: box.observed + 1 };
  assert.equal(counter(walker, later, good.last, later.observed).current, 1350);
  const minBox = {
    ...box,
    event: hock.event,
    start: hock.start,
    observed: hock.start + 1000,
    teams: ["WSH", "MIN"],
    credits: [
      {
        team: "MIN",
        player: hock.athlete,
        stats: { receptions: 3, receivingYards: 30, receivingTouchdowns: 1 },
      },
    ],
  };
  assert.equal(counter(hock, minBox, undefined, minBox.observed).current, 6);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCredits } from "../src/lib/nfl-credit";
import { baselineFor, belongs, counter } from "../src/lib/nfl-counter";
import { nflIncentiveCard } from "../src/lib/nfl-incentives";

// The saved ESPN halftime response preserves box values but strips IDs.
// IDs, timestamps, contract, earlier and corrected readings are synthetic.
const file = readFileSync("tests/fixtures/espn-nfl-car-tb-half.json", "utf8");
const kickoff = "2026-12-01T01:15:00Z",
  start = Date.parse(kickoff),
  now = start + 3600000;
const game = "e011b102-57da-4d2e-bbed-48eb8f974fa7";
const source = "https://www.nfl.com/stats/example";
const m = {
  kind: "nfl-counter-v1",
  slug: "test-at-test",
  baselineAt: new Date(start - 60000).toISOString(),
  gsis: "00-0000001",
  athlete: "100",
  game,
  event: "123",
  team: "CAR",
  week: 12,
  throughWeek: 11,
  season: 2026,
  kickoff,
  metric: "receptions",
  threshold: 52,
  tier: 1,
  source,
  compensation: "salary escalator",
  basis: "total tier",
  amount: 300,
  qualifier: "Playoffs AND snap share still pending",
};
const term = {
  id: "synthetic",
  season: 2026,
  tier: 1,
  threshold: 52,
  category: "receptions",
  payout_usd: 300,
  contracts: {
    status: "active",
    team: "CAR",
    effective_from: "2026-03-01",
    effective_to: "2027-03-01",
    contract_players: {
      league: "nfl",
      display_name: "Test",
      league_player_id: m.gsis,
      espn_id: m.athlete,
    },
  },
  published: true,
  verification_status: "primary_verified",
  incentive_status: "active",
  measure: "total",
  team_dependent: true,
  last_verified_at: new Date(start - 60000).toISOString(),
  conditions: [{ text: "Playoffs" }],
  contract_incentive_sources: [
    {
      stance: "supports",
      contract_sources: {
        url: "https://example.org",
        publisher: "Test",
        kind: "public_contract",
      },
    },
  ],
};
const row = {
  stat_source: "manual_admin",
  as_of: term.last_verified_at,
  stat_value: 48,
  computed: m,
};
const b = baselineFor(term, row, now)!;
function fixture() {
  const f = JSON.parse(file);
  f.header.id = f.header.competitions[0].id = m.event;
  f.header.season = { year: 2026, type: 2 };
  const groups = f.boxscore.players[0].statistics;
  groups[2].athletes[0].athlete.id = "100";
  groups[4].athletes[0].athlete.id = "101";
  return f;
}
function snap(n: string, at: number) {
  const f = fixture();
  f.boxscore.players[0].statistics[2].athletes[0].stats[0] = n;
  return parseCredits(f, m.event, at)!;
}
test("registered term to recorded halftime crossing, duplicate, nullification, delay and official correction", () => {
  const card = nflIncentiveCard(
    { ...term, contract_incentive_progress: [row] },
    now,
  )!;
  assert.deepEqual(card.baseline, b);
  assert.equal(
    nflIncentiveCard(
      { ...term, published: false, contract_incentive_progress: [row] },
      now,
    ),
    null,
  );
  const before = counter(b, snap("3", now - 20000), undefined, now);
  assert.equal(before.remaining, 1);
  const box = parseCredits(fixture(), m.event, now)!;
  const hit = counter(b, box, before.last, now);
  assert.equal(hit.current, 52);
  assert.equal(hit.remaining, 0);
  assert.deepEqual(counter(b, box, hit.last, now), hit);
  const reversed = counter(b, snap("3", now + 20000), hit.last, now + 20000);
  assert.equal(reversed.remaining, 1);
  for (const delayed of [
    undefined,
    box,
    snap("", now + 30000),
    snap("3", now + 20000),
  ]) {
    const retained = counter(b, delayed, reversed.last, now + 180000);
    assert.equal(retained.current, 51);
    assert.equal(retained.stale, true);
  }
  const post = counter(
    b,
    { ...box, phase: "post", observed: now + 40000 },
    reversed.last,
    now + 40000,
  );
  assert.equal(post.last?.phase, "post");
  const final = {
    ...row,
    as_of: new Date(now + 9000000).toISOString(),
    stat_value: 51,
    computed: {
      ...m,
      final: {
        baseline: 48,
        gamebook: source,
        credit: 3,
      },
    },
  };
  const official = baselineFor(term, final, now + 9000000)!;
  const result = counter(official, box, post.last, now + 9000000);
  assert.equal(result.remaining, 1);
  assert.equal(result.last, undefined);
  assert.equal(
    baselineFor(term, { ...final, stat_value: 52 }, now + 9000000),
    null,
  );
});
test("no loose team, event, season, time, player or metric matching", () => {
  const room = { id: game, start: kickoff, away: "CAR", home: "TB" };
  assert.ok(belongs(b, room));
  assert.ok(!belongs(b, { ...room, id: "elsewhere" }));
  const box = snap("4", now);
  for (const diff of [
    { event: "42" },
    { teams: ["NYG", "TB"] },
    { start: start + 1 },
    { season: 2025 },
    { observed: now + 1 },
    { credits: [...box.credits, ...box.credits] },
    { credits: box.credits.map((c) => ({ ...c, player: "25" })) },
  ]) {
    assert.equal(counter(b, { ...box, ...diff }, undefined, now).credit, null);
  }
  for (const diff of [
    { gsis: "00-0000002" },
    { athlete: "101" },
    { team: "TB" },
    { season: 2025 },
    { tier: 2 },
    { threshold: 49 },
    { amount: 500 },
    { metric: "soloTackles" },
    { throughWeek: 12 },
    { source: "https://www.nfl.com.example.org/x" },
  ])
    assert.equal(
      baselineFor(term, { ...row, computed: { ...m, ...diff } }, now),
      null,
    );
  assert.equal(
    baselineFor(term, { ...row, stat_source: "nflverse" }, now),
    null,
  );
  assert.equal(
    baselineFor(
      term,
      { ...row, computed: { ...m, baselineAt: kickoff }, as_of: kickoff },
      now,
    ),
    null,
  );
  assert.equal(parseCredits(JSON.parse(file), m.event, now), undefined);
  assert.equal(parseCredits(fixture(), "999", now), undefined);
  assert.equal(parseCredits(fixture(), m.event, NaN), undefined);
});
test("recorded stat keys are distinct, zero is explicit and missing is unknown", () => {
  const box = parseCredits(fixture(), m.event, now)!;
  assert.equal(
    counter({ ...b, metric: "receivingYards" }, box, undefined, now).credit,
    102,
  );
  assert.equal(
    counter({ ...b, metric: "receivingTouchdowns" }, box, undefined, now)
      .credit,
    0,
  );
  assert.equal(
    counter(
      { ...b, athlete: "101", metric: "totalTackles" },
      box,
      undefined,
      now,
    ).credit,
    4,
  );
  assert.equal(
    counter(
      { ...b, athlete: "101", metric: "soloTackles" },
      box,
      undefined,
      now,
    ).credit,
    3,
  );
  for (const n of ["", "-", "DNP", "1.5", "-3"])
    assert.equal(counter(b, snap(n, now), undefined, now).credit, null);
  const f = fixture();
  f.boxscore.players[0].statistics[2].athletes[0].didNotPlay = true;
  assert.equal(
    counter(b, parseCredits(f, m.event, now), undefined, now).credit,
    null,
  );
  const availability = { source, at: row.as_of };
  assert.equal(
    counter(
      { ...b, availability: { ...availability, status: "inactive" } },
      box,
      undefined,
      now,
    ).credit,
    null,
  );
  assert.equal(
    counter(
      { ...b, availability: { ...availability, status: "injured" } },
      box,
      undefined,
      now,
    ).credit,
    4,
  );
});

test("existing summary transport through rendered counter, no network or payment claim", async (t) => {
  t.mock.method(Date, "now", () => now);
  const { fetchGameSummary } = await import("../src/lib/live-fetch");
  const { Counter } = await import(
    "../src/components/contract-intel/nfl-counter"
  );
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json(fixture(), {
      headers: { Date: new Date(now).toUTCString() },
    }),
  );
  const summary = await fetchGameSummary("nfl", { id: m.event });
  assert.equal(fetch.mock.callCount(), 1);
  assert.ok(summary?.nflCredits);
  const html = renderToStaticMarkup(
    createElement(Counter, { baseline: b, box: summary.nflCredits }),
  );
  for (const text of [
    "Future salary escalator",
    "total tier",
    "Playoffs AND snap share still pending",
    "NFL through Week 11",
    "52 of 52",
    "Stat target reached",
    "Week 12 credited · 4",
    "Provisional ESPN box score",
    "Payment unconfirmed",
  ])
    assert.ok(html.includes(text), text);
});

test("passing and rushing meters use separate credited columns even for one athlete", () => {
  const f = fixture();
  const [pass, rush] = f.boxscore.players[0].statistics;
  for (const group of [pass, rush]) {
    const a = group.athletes[0];
    a.athlete.id = "102";
    a.didNotPlay = false;
    a.stats[group.keys.indexOf(group.name + "Yards")] =
      group === pass ? "123" : "-2";
    a.stats[group.keys.indexOf(group.name + "Touchdowns")] =
      group === pass ? "2" : "0";
  }
  const box = parseCredits(f, m.event, now)!;
  for (const [metric, amount] of [
    ["passingYards", 123],
    ["rushingYards", -2],
    ["passingTouchdowns", 2],
    ["rushingTouchdowns", 0],
  ] as const) {
    const input = {
      kind: "reported",
      athlete: "102",
      team: b.team,
      season: b.season,
      threshold: 200,
      value: 48,
      source,
      week: b.week,
      throughWeek: b.throughWeek,
      at: b.at,
      before: b.before,
      event: b.event,
      game: b.game,
      slug: b.slug,
      start: b.start,
      metric,
    } as const;
    assert.equal(counter(input, box, undefined, now).credit, amount);
  }
});
test("recorded compact passing columns credit yards and TDs only with exact labels", () => {
  const f = fixture(),
    g = f.boxscore.players[0].statistics[0];
  g.athletes[0].athlete.id = "999999";
  const stats = () =>
    parseCredits(f, m.event, now)?.credits.find((c) => c.player === "999999")
      ?.stats;
  assert.deepEqual(stats(), { passingYards: 195, passingTouchdowns: 1 });
  g.labels.reverse();
  assert.equal(stats(), undefined);
});

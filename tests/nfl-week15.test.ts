import test from "node:test";
import assert from "node:assert/strict";
import { reports, week15Release } from "../src/lib/nfl-report-batch";
import {
  needsReports,
  reportGames,
  week15Games,
} from "../src/lib/nfl-report-games";
import identities from "../src/lib/nfl-portraits.json";
import { counter } from "../src/lib/nfl-counter";
import { GET } from "../src/app/api/nfl/incentives/route";
const now = Date.parse(week15Release.checked);
const rows = reports(now);
test("Week 15 • finite Eastern window, no Week 14 carryover or stale rooms", () => {
  assert.deepEqual(reports(now - 1), []);
  assert.equal(rows.length, 10);
  assert.equal(new Set(rows.map((r) => r.id)).size, 10);
  assert.equal(new Set(rows.map((r) => r.player)).size, 9);
  assert.equal(reports(Date.parse("2026-12-22T23:59:59-05:00")).length, 10);
  // Week 16 takes over at the same instant; no Week 15 row carries over.
  assert.ok(
    reports(Date.parse("2026-12-23T00:00:00-05:00")).every(
      (r) => !r.id.startsWith(week15Release.task),
    ),
  );
  assert.ok(!needsReports(reportGames.NYGSEA, now));
  assert.ok(!needsReports(week15Games.DETMIN, Date.parse("2026-12-13T15:00Z")));
  assert.deepEqual(
    rows.map((r) => [r.player, r.metric, r.value, r.threshold]),
    [
      ["Emanuel Wilson", "rushingYards", 562, 600],
      ["Isaiah Likely", "receivingTouchdowns", 9, 10],
      ["Christian Watson", "receivingYards", 1132, 1200],
      ["Chris Olave", "receivingYards", 1150, 1200],
      ["Jacob Martin", "sacks", 9.5, 10],
      ["Tyler Allgeier", "rushingYards", 630, 650],
      ["Ryan Flournoy", "receivingYards", 510, 550],
      ["T.J. Hockenson", "receivingYards", 572, 600],
      ["T.J. Hockenson", "receptions", 55, 60],
      ["Hunter Henry", "receptions", 44, 50],
    ],
  );
  assert.match(rows.find((r) => r.team === "DAL")!.condition!, /playoffs/);
  const games = [
    {
      game: "c960e13f-de83-4e78-af10-1143323a3491",
      event: "401873125",
      slug: "sea-phi-2026-2-15",
      kickoff: "2026-12-19T22:00:00.000Z",
    },
    {
      game: "ea3f0505-6e3e-4086-9d0e-87b229e5d952",
      event: "401873133",
      slug: "mia-gb-2026-2-15",
      kickoff: "2026-12-20T18:00:00.000Z",
    },
    {
      game: "ed9f7e0a-57e0-4626-831e-6bbd1f6a7885",
      event: "401873131",
      slug: "ind-ten-2026-2-15",
      kickoff: "2026-12-20T18:00:00.000Z",
    },
    {
      game: "62d8c3f0-1d3a-4bc9-bbca-09f5f90a24d6",
      event: "401873130",
      slug: "cle-nyg-2026-2-15",
      kickoff: "2026-12-20T18:00:00.000Z",
    },
    {
      game: "7abeeaae-de4f-4da9-ae2f-3a1a52b755e8",
      event: "401873134",
      slug: "no-tb-2026-2-15",
      kickoff: "2026-12-20T18:00:00.000Z",
    },
    {
      game: "1ad558b0-6404-4684-8512-6b5480d174f9",
      event: "401873135",
      slug: "nyj-ari-2026-2-15",
      kickoff: "2026-12-20T21:05:00.000Z",
    },
    {
      game: "da686b7d-5ac0-48ba-add1-76d7db49a7e7",
      event: "401873136",
      slug: "dal-lar-2026-2-15",
      kickoff: "2026-12-20T21:25:00.000Z",
    },
    {
      game: "26418c9e-e883-448a-9461-3a57500cddcf",
      event: "401873138",
      slug: "det-min-2026-2-15",
      kickoff: "2026-12-21T01:20:00.000Z",
    },
    {
      game: "6c25254d-ef63-41ec-ae88-2f94a734ebcd",
      event: "401873139",
      slug: "ne-kc-2026-2-15",
      kickoff: "2026-12-22T01:15:00.000Z",
    },
  ];
  for (const row of rows) {
    assert.equal(row.throughWeek, 14);
    assert.equal(row.publisher, "Action Network");
    assert.match(row.url, /^https:\/\/www\.actionnetwork\.com\//);
    const game = games.find(
      (g) => g.game === (row.baseline ?? row.settled)?.game,
    )!;
    assert.ok(!!game && needsReports(game.game, now));
    assert.ok(game.slug.split("-").includes(row.team.toLowerCase()));
    if (!row.baseline) {
      assert.equal(row.player, "Jacob Martin");
      continue;
    }
    const b = row.baseline;
    assert.equal(
      b.athlete,
      identities.portraits[
        row.player.toLowerCase() as keyof typeof identities.portraits
      ],
    );
    assert.equal(b.week, 15);
    assert.equal(b.start, Date.parse(game.kickoff));
    assert.equal(b.slug, game.slug);
    assert.equal(b.event, game.event);
    assert.ok(b.before < b.start);
  }
});
test("Week 15 • Likely starts at nine and only a matching new event can add a touchdown", () => {
  const b = rows.find((r) => r.team === "NYG")!.baseline!;
  const box = {
    season: 2026,
    teams: ["CLE", "NYG"],
    event: b.event,
    start: b.start,
    phase: "in" as const,
    observed: b.start + 1,
    credits: [
      { team: "NYG", player: b.athlete, stats: { receivingTouchdowns: 1 } },
    ],
  };
  assert.equal(
    counter(b, { ...box, event: "401873121" }, undefined, box.observed).current,
    null,
  );
  const hit = counter(b, box, undefined, box.observed);
  assert.equal(hit.current, 10);
  assert.equal(counter(b, box, hit.last, box.observed).current, 10);
  box.observed++;
  box.credits[0].stats.receivingTouchdowns = 0;
  assert.equal(counter(b, box, hit.last, box.observed).current, 9);
});
test("Week 15 • member endpoint serves this batch only after age verification", async (t) => {
  t.mock.method(Date, "now", () => now);
  let verified = false;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const u = String(input instanceof Request ? input.url : input);
    if (u.endsWith("/auth/v1/user"))
      return Response.json({ id: "synthetic", email_confirmed_at: "yes" });
    if (u.endsWith("/membership_status"))
      return Response.json({ allowed: true });
    if (u.endsWith("/age_verification_status"))
      return Response.json({ required: true, verified });
    throw Error("unexpected request");
  });
  const req = new Request("https://example.org/api/nfl/incentives", {
    headers: { Authorization: "Bearer test" },
  });
  assert.equal((await GET(req)).status, 403);
  verified = true;
  const res = await GET(req);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), rows);
});

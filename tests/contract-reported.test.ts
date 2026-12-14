import test from "node:test";
import assert from "node:assert/strict";
import { finals, reports, release } from "../src/lib/nfl-report-batch";
import { belongs, counter } from "../src/lib/nfl-counter";
import identities from "../src/lib/nfl-portraits.json";
import {
  needsReports,
  reportGames,
  reportsActive,
} from "../src/lib/nfl-report-games";
import { GET } from "../src/app/api/nfl/incentives/route";

const now = Date.parse("2026-12-13T14:00:00Z");
const rows = reports(now);
test("reported batch is dated, attributed, distinct and expires", () => {
  assert.equal(rows.length, 37);
  assert.equal(new Set(rows.map((r) => r.id)).size, 37);
  for (const r of rows) {
    assert.equal(new URL(r.url).hostname, "images.actionnetwork.com");
    assert.equal(new URL(r.source).hostname, "www.nfl.com");
    if (!r.athlete) {
      assert.equal(r.metric, "sacks");
      assert.equal(r.baseline, null);
    } else
      assert.equal(
        identities.portraits[
          r.player.toLowerCase() as keyof typeof identities.portraits
        ],
        r.athlete,
      );
    assert.ok(!("payout" in r || "verified" in r));
  }
  assert.equal(rows.filter((r) => r.milestone).length, 14);
  assert.equal(rows.filter((r) => r.team === "MIN" && r.baseline).length, 0);
  assert.equal(rows.find((r) => r.threshold === 52)?.value, 55);
  assert.deepEqual(reports(Date.parse(release.checked) - 1), []);
  assert.deepEqual(reports(Date.parse(release.expires)), []);
});
test("full team names resolve only in the approved room and cumulative totals can reverse", () => {
  const b = rows.find((r) => r.threshold === 1100)!.baseline!;
  const room = {
    id: b.game,
    start: new Date(b.start).toISOString(),
    home: "Green Bay Packers",
    away: "Buffalo Bills",
  };
  assert.ok(belongs(b, room));
  assert.ok(!belongs(b, { ...room, id: "other" }));
  assert.ok(!belongs(b, { ...room, home: "New York Giants" }));
  const box = {
    event: b.event,
    season: b.season,
    start: b.start,
    teams: ["GB", "BUF"],
    phase: "in" as const,
    observed: b.start + 10000,
    credits: [{ player: b.athlete, team: "GB", stats: { receivingYards: 16 } }],
  };
  const hit = counter(b, box, undefined, box.observed);
  assert.equal(hit.remaining, 0);
  assert.deepEqual(counter(b, box, hit.last, box.observed), hit);
  const fixed = counter(
    b,
    {
      ...box,
      observed: box.observed + 1,
      credits: [{ ...box.credits[0], stats: { receivingYards: 14 } }],
    },
    hit.last,
    box.observed + 1,
  );
  assert.equal(fixed.remaining, 2);
});
test("owner claims in query or headers never authorize access. Member and age checks fail closed", async (t) => {
  t.mock.method(Date, "now", () => now);
  const req = (signed: boolean) =>
    new Request("https://example.org/api/nfl/incentives?owner=true", {
      headers: {
        "x-owner-approved": "true",
        ...(signed ? { Authorization: "Bearer test" } : {}),
      },
    });
  assert.equal((await GET(req(false))).status, 401);
  let allowed = false,
    verified = false,
    broken = false;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith("/auth/v1/user"))
      return Response.json({
        id: "synthetic",
        email_confirmed_at: "2026-12-01",
      });
    if (url.endsWith("/membership_status")) return Response.json({ allowed });
    if (url.endsWith("/age_verification_status"))
      return Response.json(broken ? {} : { required: true, verified });
    throw new Error("unexpected URL");
  });
  assert.equal((await GET(req(true))).status, 403);
  allowed = true;
  assert.equal((await GET(req(true))).status, 403);
  verified = true;
  const res = await GET(req(true));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(await res.json(), rows);
  broken = true;
  assert.equal((await GET(req(true))).status, 503);
});

test("only the desk and mapped Week 14 rooms request reports", () => {
  assert.equal(reportsActive(Date.parse(release.checked) - 1), false);
  assert.equal(reportsActive(now), true);
  assert.equal(reportsActive(Date.parse(release.expires)), false);
  assert.ok(needsReports());
  assert.equal(needsReports("unrelated-game"), false);
  for (const row of rows) {
    if (row.baseline) assert.ok(needsReports(row.baseline.game));
  }
});

test("a Week 14 final moves the player through Week 14 and stops the live counter", () => {
  const likely = (at: number) =>
    reports(at).filter((r) => r.athlete === "4361050");
  for (const r of likely(now)) {
    assert.equal(r.throughWeek, 13);
    assert.ok(r.baseline);
  }
  const done = likely(Date.parse(finals["4361050"].posted));
  assert.deepEqual(
    done.map((r) => [
      r.metric,
      r.value,
      r.threshold,
      r.throughWeek,
      r.baseline,
    ]),
    [
      ["receivingYards", 763, 750, 14, null],
      ["receptions", 71, 70, 14, null],
      ["receivingTouchdowns", 9, 10, 14, null],
    ],
  );
  const nygsea = {
    id: reportGames.NYGSEA,
    start: "2026-12-13T21:25:00.000Z",
    away: "New York Giants",
    home: "Seattle Seahawks",
  };
  for (const r of done) {
    assert.ok(r.settled && belongs(r.settled, nygsea));
    assert.ok(!belongs(r.settled, { ...nygsea, id: "other" }));
  }
  const other = reports(Date.parse(finals["4361050"].posted)).find(
    (r) => r.threshold === 1100,
  )!;
  assert.equal(other.value, 1084);
  assert.ok(other.baseline);
});

test("completed targets lead the tracker", async () => {
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(
    new URL(
      "../src/components/contract-intel/nfl-incentives.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(src, /v >= c\.threshold \? 0 : 2/);
  assert.match(src, /\? "Completed"/);
});

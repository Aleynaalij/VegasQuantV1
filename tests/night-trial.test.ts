import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Trial } from "../scripts/night/trial";
import { inspect, sources, contracts } from "../scripts/night/proof";
import { reconcile } from "../scripts/night/reconcile";
import { lab, week } from "../scripts/night/trial-fixtures";
import { sample, slate, at } from "../scripts/night/window-fixtures";

const first = at("14:35:00");
const second = at("15:35:00");
const start = () => sample("14:35:00", "14:20:02");
const live = () => new Trial(":memory:", slate, { lane: "approved" });

test("SYNTHETIC • approved-reader policy • query time, row counts, successful jobs and fixture keys supply no authority", async () => {
  const source = lab(),
    db = live();
  const r = start();
  r.runs[0].status = "succeeded";
  const p = source.ports(r, first);
  let query = "";
  await db.observe(
    {
      ...p,
      read: async (sql, signal) => {
        query = sql;
        return {
          ...(await p.read(sql, signal)),
          through: Object.fromEntries(sources.map((s) => [s, first])),
        };
      },
    },
    () => first,
  );
  assert.equal(query, readFileSync("scripts/night/observation.sql", "utf8"));
  assert.equal(query.split(";").length, 2);
  assert.doesNotMatch(
    query,
    /\b(insert|delete|update|grant|execute|call|copy|create|alter|drop|http_post)\b/i,
  );
  const check = (await db.replay(first)).checks[0];
  assert.equal(check.status, "unknown");
  assert.equal(check.publication, "stored Dealer card");
  assert.equal(check.memberVisibility, "unverified");
  for (const s of sources) {
    assert.equal(check.through[s], null);
    assert.equal(check.sources[s], "missing " + contracts[s]);
  }
  db.close();
});

test("SYNTHETIC • signatures bind source, slate, scan, due, counts and values", () => {
  const { issue, trust } = lab(),
    r = start();
  const rows = [{ snapshot: r }];
  const check = (seals: unknown) =>
    inspect({ rows, seals }, trust, slate, first, first);
  for (const source of sources) {
    const seals = issue(r, first);
    delete seals[source];
    assert.equal(check(seals).through[source], null);
    assert.equal(reconcile(check(seals), rows), "unknown");
    assert.equal(
      reconcile(check(issue(r, first, { [source]: { total: 500 } })), rows),
      "disagree",
    );
  }
  const forged = issue(r, first);
  forged.posts!.body.through = at("14:34:59");
  assert.equal(reconcile(check(forged), rows), "disagree");
  assert.equal(reconcile(check(issue(r, second)), rows), "disagree");
  const clean = check(issue(r, first));
  assert.equal(reconcile(clean, rows), "agree");
  clean.through.posts = at("14:35:01");
  assert.equal(reconcile(clean, rows), "disagree");
});

test("SYNTHETIC • stale feed, partial page, overflow, tombstones and hidden rows stay unknown", () => {
  const { trust, issue } = lab();
  const r = start();
  for (const changes of [
    { complete: false },
    { pages: 2 },
    { pages: 0 },
    { filtered: true },
    { deleted: true },
    { through: at("14:34:59.999999") },
  ]) {
    const rows = [{ snapshot: r }];
    const result = inspect(
      { rows, seals: issue(r, first, { posts: changes }) },
      trust,
      slate,
      first,
      first,
    );
    assert.equal(result.through.posts, null);
    assert.equal(reconcile(result, rows), "unknown");
  }
  for (const snapshot of [
    { ...r, scheduleFeedAt: at("14:04:59") },
    { ...r, scan: "incomplete" as const },
    {
      ...r,
      posts: Array.from({ length: 33 }, (_, i) => ({
        ...r.posts[0],
        id: i.toString(16).padStart(64, "0"),
      })),
      postCount: 33,
    },
    { ...r, schedule: { ...r.schedule!, timezone: "America/New_York" } },
  ]) {
    const rows = [{ snapshot }];
    const output = inspect(
      { rows, seals: issue(snapshot, first) },
      trust,
      slate,
      first,
      first,
    );
    assert.equal(reconcile(output, rows), "unknown");
  }
});

test("SYNTHETIC • independent raw receipts disagree, stop before another read", async () => {
  const s = lab();
  for (const mutate of [
    "attempt",
    "eligibility",
    "journal",
    "posts",
    "schedule",
  ]) {
    const db = new Trial(":memory:", slate, s.trust);
    const original = start(),
      p = s.ports(start(), first);
    if (mutate === "attempt") original.runs[0].status = "succeeded";
    if (mutate === "eligibility") original.eligibleGames++;
    if (mutate === "journal") original.journal!.status = "FAILED";
    if (mutate === "posts") original.posts = [];
    if (mutate === "schedule") original.schedule!.active = false;
    await db.observe(
      { ...p, originals: async () => [{ snapshot: original }] },
      () => first,
    );
    assert.equal(db.stopped, "verifier disagreement");
    let calls = 0;
    await db.observe(
      {
        ...p,
        read: async () => {
          calls++;
          throw Error();
        },
      },
      () => second,
    );
    assert.equal(calls, 0);
    db.close();
  }
});

test("SYNTHETIC • cutoff, repeated delivery, distinct cards and conflicting backfill", async () => {
  const s = lab();
  for (const delayed of [false, true]) {
    const db = new Trial(":memory:", slate, s.trust);
    const r = start();
    r.posts.push({ ...r.posts[0] });
    await db.observe(s.ports(r, first), () => first);
    const cutoff = await db.replay(first);
    assert.equal(cutoff.covered, 1);
    assert.equal(cutoff.checks[0].status, "on time");
    const b = sample("15:35:02", "14:20:02");
    b.posts.push({
      ...b.posts[0],
      id: "b".repeat(64),
      publishedAt: delayed ? at("14:22:00") : at("15:23:00"),
    });
    b.postCount = 2;
    await db.observe(s.ports(b, second), () => at("15:35:05"));
    assert.deepEqual(await db.replay(second), cutoff);
    assert.deepEqual(await db.replay(at("15:35:04.999999")), cutoff);
    const result = await db.replay(at("15:35:05"));
    assert.equal(result.checks[1].status, delayed ? "unknown" : "duplicate");
    assert.equal(db.stopped, delayed ? "contradictory evidence" : null);
    db.close();
  }
});

test("SYNTHETIC • cancellation and restart preserve unknowns and permanent stop across readers", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "proof-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "test.db"),
    s = lab(),
    p = s.ports(start(), first);
  const c = new AbortController();
  const db = new Trial(file, slate, s.trust);
  let aborted = false;
  const pending = db.observe(
    {
      ...p,
      read: async (_, signal) =>
        new Promise((_, reject) => {
          signal.addEventListener("abort", () => {
            aborted = true;
            reject(Error("sensitive"));
          });
        }),
    },
    () => first,
    c.signal,
  );
  setImmediate(() => c.abort());
  await pending;
  assert.ok(aborted);
  db.close();
  const next = new Trial(file, slate, s.trust);
  await next.observe(p, () => first);
  assert.equal((await next.replay(first)).unknown, 1);
  const times = [second, at("15:36:00.000001")];
  await next.observe(s.ports(sample("15:35:00"), second), () => times.shift()!);
  assert.equal(next.stopped, "two consecutive incomplete observations");
  next.close();
  const final = new Trial(file, slate, s.trust);
  assert.equal(final.stopped, "two consecutive incomplete observations");
  assert.equal((await final.replay(at("16:00:00"))).unknown, 2);
  final.close();
  assert.throws(() => new Trial(file, slate, { lane: "approved" }));
});

test("SYNTHETIC • lost isolation, unauthorized capability and missed points prevent reads", async () => {
  const s = lab();
  for (const reason of [
    "lost isolation",
    "unauthorized capability",
    "two consecutive incomplete observations",
  ]) {
    const db = new Trial(":memory:", slate, s.trust);
    let hits = 0;
    await db.observe(
      {
        ...s.ports(start(), first),
        isolated: () => reason !== "lost isolation",
        readOnly: () => reason !== "unauthorized capability",
        read: async () => {
          hits++;
          throw Error();
        },
      },
      () => at("16:05:00"),
    );
    assert.equal(db.stopped, reason);
    assert.equal(hits, 0);
    db.close();
  }
});

test("SYNTHETIC • Eastern DST week, four UTC points daily, recovery requires verified deadline", async () => {
  const r = await week();
  assert.equal(r.stop, null);
  assert.equal(r.evidenceThresholdMet, true);
  assert.equal(r.slates[4].duplicateDetectionSeconds, 903);
  assert.deepEqual(
    [
      r.covered,
      r.unknown,
      r.eligibleVerified,
      r.falseAlarms,
      r.missedIncidents,
    ],
    [27, 1, 6, 0, 0],
  );
  assert.deepEqual(
    r.slates.map((d) => d.outcome),
    [
      "on time",
      "confirmed miss, recovered",
      "late card, recovery unverified",
      "confirmed miss, absent through close",
      "duplicate",
      "on time",
      "on time",
    ],
  );
  assert.deepEqual(
    r.slates.map((d) => d.detectionSeconds),
    [null, 605, null, 605, null, null, null],
  );
  assert.equal(r.slates[2].id, "nba-threes:2026-03-08");
});

test("SYNTHETIC • a missing second reader cannot erase a stored fact or verify the day", async () => {
  const s = lab(),
    db = new Trial(":memory:", slate, s.trust);
  await db.observe(
    {
      ...s.ports(start(), first),
      originals: async () => {
        throw Error("no path");
      },
    },
    () => first,
  );
  const report = await db.replay(first);
  assert.equal(report.checks[0].publication, "stored Dealer card");
  assert.equal(report.checks[0].review, "unknown");
  assert.equal(report.unknown, 1);
  assert.equal(report.evidenceThresholdMet, false);
  db.close();
});

test("SYNTHETIC • a reader losing isolation mid-read cannot commit its results", async () => {
  const s = lab(),
    db = new Trial(":memory:", slate, s.trust);
  let safe = true;
  const p = s.ports(start(), first);
  await db.observe(
    {
      ...p,
      isolated: () => safe,
      read: async (q, sig) => {
        safe = false;
        return p.read(q, sig);
      },
    },
    () => first,
  );
  const r = await db.replay(first);
  assert.equal(r.stop, "lost isolation");
  assert.equal(r.checks.length, 0);
  db.close();
});

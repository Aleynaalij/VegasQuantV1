import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { WindowLog } from "../scripts/night/window";
import {
  sample,
  slate,
  marks,
  at,
  exercise,
} from "../scripts/night/window-fixtures";
import { observation } from "../scripts/night/history";

test("SYNTHETIC • running observations survive terminal updates without time travel", () => {
  const a = sample("14:35:00");
  Object.assign(a.runs[0], { completedAt: null, status: "running" });
  const b = sample("15:35:02", "15:20:02");
  b.availableAt = at("15:35:05");
  b.runs[0].completedAt = at("14:36:00");
  const rows = [b, a, b].map((snapshot) => ({ snapshot }));
  const first = observation(rows, slate, at("15:35:04.999999"));
  assert.deepEqual(first, observation([{ snapshot: a }], slate, first.asOf));
  assert.equal(first.evidence?.runs[0].status, "running");
  assert.equal(first.evidence?.runs[0].completedAt, null);
  assert.equal(first.status, "unknown");
  const last = observation(rows, slate, b.availableAt);
  assert.equal(last.id, first.id);
  assert.equal(last.status, "on time");
  assert.equal(last.review, "verified");
  assert.equal(last.evidence?.attemptCount, 2);
  assert.deepEqual(
    last.evidence?.observations.map((r) => r.status),
    ["running", "failed", "succeeded"],
  );
  assert.deepEqual(
    last.evidence?.runs.map((r) => r.status),
    ["failed", "succeeded"],
  );
  for (const bad of [
    { status: "failed", completedAt: null },
    { status: "running", completedAt: at("14:36:00") },
    { startedAt: at("14:20:01") },
  ]) {
    const changed = structuredClone(b);
    Object.assign(changed.runs[0], bad);
    assert.equal(
      observation(
        [{ snapshot: a }, { snapshot: changed }],
        slate,
        b.availableAt,
      ).evidence,
      null,
    );
  }
});

test("SYNTHETIC • earlier tick verifies on its own clock even with a running job", () => {
  const early = sample("14:35:00", "14:34:00");
  Object.assign(early.runs[0], { status: "running", completedAt: null });
  const future = sample("15:35:02");
  future.scan = "incomplete";
  const first = observation(
    [{ snapshot: future }, { snapshot: early }],
    slate,
    early.checkedAt,
  );
  assert.equal(first.status, "on time");
  assert.equal(first.review, "verified");
  assert.equal(first.evidence?.runs.length, 1);
});

test("SYNTHETIC • deadline, confirmation and close reconcile independently", async () => {
  const cases = await exercise();
  assert.deepEqual(
    cases.map((c) => c.outcome),
    [
      "confirmed miss, recovered",
      "confirmed miss, absent through close",
      "late card, recovery unverified",
      "on time",
      "duplicate",
    ],
  );
  assert.deepEqual(
    cases.map((c) => c.covered),
    [4, 4, 3, 4, 4],
  );
  assert.deepEqual(
    cases.map((c) => c.detectionSeconds),
    [605, 605, null, null, null],
  );
  assert.deepEqual(
    cases[0].checkpoints.map((c) => c.status),
    ["pending", "pending", "missing", "late"],
  );
  assert.equal(cases[2].checkpoints[1].status, "unknown");
});

test("SYNTHETIC • first committed receipt survives restart, repeated delivery and late arrival", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "night-window-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "log.db");
  const writer = new WindowLog(file);
  const snapshot = sample("15:35:01", "15:20:02");
  snapshot.posts.push({ ...snapshot.posts[0] });
  const read = async () => ({
    rows: [{ snapshot }],
    through: marks(snapshot.checkedAt),
  });
  await writer.collect(slate, "deadline", read, () => at("15:35:05"));
  writer.close();
  const db = new WindowLog(file);
  t.after(() => db.close());
  let calls = 0;
  await db.collect(
    slate,
    "deadline",
    async () => {
      calls++;
      return read();
    },
    () => at("15:35:06"),
  );
  assert.equal(calls, 0);
  assert.equal(db.replay(slate, at("15:35:00")).views[1].entry, null);
  const view = db.replay(slate, at("15:35:05")).views[1];
  assert.equal(view.view?.status, "on time");
  assert.equal(view.view?.evidence?.posts.length, 1);
  assert.equal(view.entry?.availableAt, at("15:35:05"));
  assert.equal(view.entry?.through.posts, at("15:35:01"));
  const later = sample("15:45:01", "15:20:02");
  later.posts.push({ ...later.posts[0], id: "b".repeat(64) });
  later.postCount = 2;
  await db.collect(
    slate,
    "confirmation",
    async () => ({
      rows: [{ snapshot: later }],
      through: marks(later.checkedAt),
    }),
    () => at("15:45:04"),
  );
  assert.equal(
    db.replay(slate, at("15:45:04")).views[2].view?.status,
    "duplicate",
  );
  assert.deepEqual(db.replay(slate, at("15:45:04")).views[1], view);
});

test("SYNTHETIC • coverage, failed refresh, too early and late clocks fail closed", async () => {
  for (const [condition, expected] of [
    ["timeout", "incomplete scan"],
    ["partial", "coverage gap"],
    ["too early", "invalid scan clock"],
    ["boundary", "covered"],
    ["too late", "outside window"],
    ["overflow", "incomplete scan"],
  ] as const) {
    const db = new WindowLog(":memory:");
    const snapshot = sample(
      condition === "too early" ? "15:34:59" : "15:35:00",
    );
    if (condition === "overflow") snapshot.scan = "incomplete";
    const through = marks(snapshot.checkedAt);
    const times = [
      at("15:35:00"),
      at(condition === "too late" ? "15:36:00.000001" : "15:36:00"),
    ];
    await db.collect(
      slate,
      "deadline",
      async () => {
        if (condition === "timeout") throw Error("untrusted");
        return {
          rows: [{ snapshot }],
          through: {
            ...through,
            journal: condition === "partial" ? null : through.journal,
          },
        };
      },
      () => times.shift()!,
    );
    const view = db.replay(slate, at("15:37:00")).views[1];
    assert.equal(view.state, expected);
    assert.equal(
      view.view?.status ?? "unknown",
      condition === "boundary" ? "pending" : "unknown",
    );
    assert.doesNotMatch(JSON.stringify(view), /untrusted/);
    db.close();
  }
});

test("SYNTHETIC SQL • read-only Postgres projection joins Dealer, journal, schedule and native attempts", async (t) => {
  const pg = new PGlite();
  const db = new WindowLog(":memory:");
  t.after(async () => {
    db.close();
    await pg.close();
  });
  await pg.exec(`
 create schema cron;
 create schema private;
 set cron.timezone='GMT';
 create table cron.job(jobname text,jobid int,schedule text,active boolean);
 create table cron.job_run_details(jobid int,runid int,start_time timestamptz,end_time timestamptz,status text);
 create table feed_runs(provider text,created_at timestamptz,id int,status text,details jsonb);
 create table nba_games(season_type int,tipoff timestamptz);
 create table private.zone_automation(name text,user_id int);
 create function private.is_dealer_publisher(int) returns boolean language sql immutable as 'select $1=7';
 create table private.nba_threes_posts(day date,status text,updated_at timestamptz,post_id int,detail text);
 create table community_posts(id int,user_id int,created_at timestamptz,card text,sport text,kind text,legs jsonb,stake int,photo_path text,title text,body text);
 insert into cron.job values('nba-threes-post',18,'20 14,15 * * *',true);
 insert into cron.job_run_details values(18,100,'2026-12-01 14:20Z','2026-12-01 14:20:04Z','failed'),(18,101,'2026-12-01 15:20Z','2026-12-01 15:20:05Z','succeeded');
 insert into feed_runs values('ESPN NBA','2026-12-01 15:33Z',1,'ok','{"dates":["20261201","20261202"]}');
 insert into nba_games values(2,'2026-12-02 01:00Z');
 insert into private.zone_automation values('nba_threes',7);
 insert into private.nba_threes_posts values('2026-12-01','POSTED','2026-12-01 15:20:04Z',123,null);
 insert into community_posts values(123,7,'2026-12-01 15:20:03Z','nba-threes:2026-12-01','nba','talk','[]',null,null,'3-point volume · Tue Dec 1','Most 3s attempted per game Most 3s made per game Research only, not picks. Box scores: ESPN.');
 begin read only;
 `);
  const stamp = at("15:35:02");
  let problem: unknown;
  await db.collect(
    slate,
    "deadline",
    async (sql) => {
      try {
        assert.equal(sql.split(";").length, 2);
        const { rows } = await pg.query(
          sql.replaceAll("statement_timestamp()", "$1::timestamptz"),
          [stamp],
        );
        return { rows, through: marks(stamp) };
      } catch (e) {
        problem = e;
        throw e;
      }
    },
    () => at("15:35:05"),
  );
  if (problem) throw problem;
  const v = db.replay(slate, at("15:35:05")).views[1].view;
  assert.equal(v?.status, "on time");
  assert.deepEqual(
    v?.evidence?.runs.map((x) => x.attemptId),
    ["100", "101"],
  );
  assert.equal(v?.evidence?.posts[0].id.length, 64);
  await pg.exec("rollback");
});

test("SYNTHETIC • disappearance or a backfilled card cannot certify a recovery", async () => {
  for (const disappeared of [true, false]) {
    const db = new WindowLog(":memory:");
    for (const [point, time] of [
      ["deadline", "15:35:02"],
      ["confirmation", "15:45:02"],
      ["close", "16:05:02"],
    ] as const) {
      const post = disappeared ? point === "deadline" : point === "close";
      const snapshot = sample(time, post ? "15:20:02" : undefined);
      await db.collect(
        slate,
        point,
        async () => ({
          rows: [{ snapshot }],
          through: marks(snapshot.checkedAt),
        }),
        () => snapshot.checkedAt,
      );
    }
    const last = db.replay(slate, at("16:06:00"));
    assert.equal(last.outcome, "unknown");
    assert.equal(last.confirmedAt, null);
    assert.equal(last.views[3].state, "source conflict");
    assert.equal(
      db.replay(slate, at("15:35:02")).views[1].view?.status,
      disappeared ? "on time" : "pending",
    );
    db.close();
  }
});

test("SYNTHETIC • a stalled read is bounded and never retried", async () => {
  const db = new WindowLog(":memory:");
  let calls = 0;
  await db.collect(
    slate,
    "deadline",
    async (_, signal) => {
      calls++;
      return new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(Error("timeout"))),
      );
    },
    () => at("15:36:00"),
  );
  assert.equal(calls, 1);
  assert.equal(
    db.replay(slate, at("15:36:00")).views[1].state,
    "incomplete scan",
  );
  db.close();
});

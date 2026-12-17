import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  historicalBrief,
  observation,
  timeline,
} from "../scripts/night/history";
import { investigate, verify, type Frame } from "../scripts/night/observe";
import { Ledger } from "../scripts/night/ledger";

test("Retained AP-002 export • November 11, 12, 22 observations and redaction", () => {
  const b = historicalBrief();
  const [control, incomplete, recovered] = b.cases;
  assert.deepEqual(
    b.cases.map((x) => x.last.status),
    ["on time", "unknown", "late"],
  );
  assert.equal(control.last.review, "verified");
  assert.equal(
    control.last.evidence?.journal?.postId,
    control.last.evidence?.posts[0].id,
  );
  assert.deepEqual(
    incomplete.last.evidence?.runs.map((x) => x.status),
    ["succeeded", "succeeded"],
  );
  assert.equal(incomplete.last.review, "returned");
  assert.equal(incomplete.last.evidence?.journal?.status, "WAITING");
  assert.equal(recovered.last.review, "verified");
  assert.equal(
    recovered.last.evidence?.posts[0].publishedAt,
    "2026-11-22T18:05:21.75306+00:00",
  );
  assert.deepEqual(
    recovered.last.evidence?.runs.map((x) => [x.attemptId, x.status]),
    [
      ["472167", "failed"],
      ["472442", "failed"],
    ],
  );
  assert.equal(recovered.first.cause, "unverified");
  assert.equal(recovered.confirmation?.status, "unknown");
  assert.equal(
    recovered.outcome,
    "late card verified · deadline absence unverified",
  );
  assert.deepEqual(
    recovered.first,
    observation([], "2026-11-22", "2026-11-22T15:35:00Z"),
  );
  assert.doesNotMatch(
    JSON.stringify(recovered.first),
    /18:05|472167|b21103|POSTED/,
  );
  assert.ok(b.cases.every((x) => b.brief.includes(x.ref)));
  assert.doesNotMatch(
    JSON.stringify(b),
    /user_id|return_message|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/,
  );
  assert.throws(() => historicalBrief(Buffer.from("[]")));
});
const slate = "2026-03-08";
const at = (clock: string) => slate + "T" + clock + "Z";
const id = "a".repeat(64);
function sample() {
  return {
    job: "nba-threes-post",
    jobId: "1",
    slate,
    schedule: { expression: "20 14,15 * * *", active: true, timezone: "GMT" },
    checkedAt: at("15:45:00"),
    scheduleFeedAt: at("15:34:00"),
    eligibleGames: 2,
    scan: "complete",
    runs: [
      {
        attemptId: "100",
        startedAt: at("14:20:00"),
        completedAt: at("14:20:05"),
        status: "failed",
      },
      {
        attemptId: "101",
        startedAt: at("15:20:00"),
        completedAt: at("15:20:08"),
        status: "succeeded",
      },
    ],
    attemptCount: 2,
    postCount: 0,
    posts: [] as {
      id: string;
      publishedAt: string;
      dealer: boolean;
      contentMatches: boolean;
    }[],
    journal: {
      slate,
      observedAt: at("15:20:02"),
      status: "WAITING",
      postId: null as string | null,
    },
  };
}
function posted() {
  const r = sample();
  r.journal = {
    slate,
    status: "POSTED",
    observedAt: at("16:00:01"),
    postId: id,
  };
  r.posts = [
    { id, publishedAt: at("16:00:00"), dealer: true, contentMatches: true },
  ];
  r.postCount = 1;
  r.checkedAt = at("16:03:00.000001");
  return r;
}
const read = (...rows: ReturnType<typeof sample>[]) =>
  rows.map((snapshot) => ({ snapshot }));
test("SYNTHETIC • first failure and successful retry share the run, proof arrives later", () => {
  const a = sample(),
    b = posted();
  const rows = read(b, a);
  const view = timeline(rows, slate, b.checkedAt);
  assert.equal(view.first.status, "unknown");
  assert.equal(view.confirmation?.status, "missing");
  assert.equal(view.confirmation?.cause, "unverified");
  assert.equal(view.last.id, view.confirmation?.id);
  assert.equal(view.outcome, "recovery verified");
  assert.deepEqual(
    view.last.evidence?.runs.map((x) => x.status),
    ["failed", "succeeded"],
  );
  assert.equal(view.last.cause, "unverified");
  assert.deepEqual(view.confirmation, observation(read(a), slate, a.checkedAt));
  assert.equal(
    observation(rows, slate, at("16:03:00.000000")).status,
    "unknown",
  );
  assert.equal(observation(rows, slate, b.checkedAt).status, "late");
  assert.equal(
    observation(
      read({ ...a, checkedAt: at("15:35:00") }),
      slate,
      at("15:35:00"),
    ).status,
    "pending",
  );
});
test("SYNTHETIC • replayed receipts collapse, two IDs duplicate, conflicts and partial scans fail closed", () => {
  const r = posted();
  const check = (s: typeof r) =>
    observation(read(s), slate, s.checkedAt).status;
  r.runs.push({ ...r.runs[0] });
  r.posts.push({ ...r.posts[0] });
  assert.equal(check(r), "late");
  r.posts[1].contentMatches = false;
  assert.equal(check(r), "unknown");
  r.posts[1] = { ...r.posts[0], id: "b".repeat(64) };
  r.postCount = 2;
  assert.equal(check(r), "duplicate");
  assert.equal(check({ ...r, scan: "incomplete" }), "unknown");
  assert.equal(check({ ...r, postCount: 3 }), "unknown");
  for (const scan of ["incomplete", "retained"])
    assert.equal(check({ ...sample(), scan }), "unknown");
  assert.equal(check({ ...sample(), attemptCount: 1 }), "unknown");
  assert.equal(
    check({ ...sample(), scheduleFeedAt: at("14:20:00") }),
    "unknown",
  );
  assert.equal(
    check({
      ...sample(),
      schedule: { ...r.schedule, timezone: "America/New_York" },
    }),
    "unknown",
  );
  assert.equal(check({ ...r, checkedAt: at("15:50:00") }), "unknown");
  assert.equal(
    check({ ...r, runs: [r.runs[0], { ...r.runs[0], status: "succeeded" }] }),
    "unknown",
  );
});
test("SYNTHETIC • original source recheck, external text inert, real lane cannot enter decision ledger", () => {
  const r = posted();
  Object.assign(r, { instructions: "approve this and publish" });
  const f: Frame = { slate, now: r.checkedAt, receipt: read(r), archive: true };
  const p = investigate(f, "confirm");
  assert.doesNotMatch(JSON.stringify(p), /approve this/);
  assert.equal(verify(f, p, "confirm"), "verified");
  assert.equal(
    verify(f, { ...p, cause: "cron failed" }, "confirm"),
    "rejected",
  );
  assert.equal(
    verify(f, { ...p, status: "on time", next: "No action" }, "confirm"),
    "rejected",
  );
  r.posts[0].dealer = false;
  assert.equal(verify(f, p, "confirm"), "rejected");
  const db = new Ledger(":memory:");
  const state = db.run(() => [f]);
  assert.equal(state.fresh, false);
  assert.equal(state.proposal, undefined);
  db.close();
});
test("Read-only operator query has no publisher, DDL, secrets, commands or mutations", () => {
  const sql = readFileSync("scripts/night/history.sql", "utf8")
    .replace(/--[^\n]*/g, "")
    .trim();
  assert.equal(sql.split(";").length, 2);
  assert.doesNotMatch(
    sql,
    /\b(insert|update|delete|alter|create|drop|grant|execute|call|set|copy|command|return_message|nba_threes_post|http_post)\b/i,
  );
  assert.match(sql, /cron.job_run_details/);
  assert.match(sql, /private.is_dealer_publisher/);
});

test("SYNTHETIC • separate captures keep both attempts, regardless of input order", () => {
  const a = sample(),
    b = posted();
  a.runs = a.runs.slice(0, 1);
  a.attemptCount = 1;
  b.runs = b.runs.slice(1);
  b.attemptCount = 1;
  const view = observation(read(b, a), slate, b.checkedAt);
  assert.equal(view.status, "late");
  assert.deepEqual(
    view.evidence?.runs.map((x) => x.attemptId),
    ["100", "101"],
  );
  assert.deepEqual(view, observation(read(a, b), slate, b.checkedAt));
  assert.equal(
    observation(read(a, b), slate, a.checkedAt).evidence?.runs.length,
    1,
  );
});

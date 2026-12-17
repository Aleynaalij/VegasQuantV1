import { asOf, positive, covered, checkPositive } from "./archive";
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  assessPublication,
  evidenceSchema,
} from "../../src/lib/nba-publication-intelligence";

export const digest = (data: unknown) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");
export const rules = ["confirm", "failure-fast", "all-fast"] as const;
export type Rule = (typeof rules)[number];
export type Status =
  | "on time"
  | "held"
  | "late"
  | "missing"
  | "duplicate"
  | "unknown"
  | "pending";
export const job = "nba-threes-post";
const schema = evidenceSchema.extend({
  job: z.literal(job),
  complete: z.literal(true),
  refreshed: z.literal(true),
});
export type Snapshot = z.infer<typeof schema>;
export type Frame = {
  slate: string;
  now: string;
  receipt: unknown;
  archive?: true;
};
const minute = 60000;
const sources = [
  "cron.job",
  "cron.job_run_details",
  "feed_runs",
  "private.nba_threes_posts",
  "community_posts",
];
function cause(status: Status, r?: Snapshot) {
  return status === "missing" && r?.journal?.status === "FAILED"
    ? "Publisher recorded FAILED. Root cause unverified."
    : "unverified";
}
const instructions = {
  "on time": "No action",
  held: "Respect the verified skip",
  late: "Reconcile recovery latency",
  missing:
    "Inspect publisher failure and absence of a Zone card. Do not retry.",
  duplicate: "Compare distinct Dealer post IDs before reconciliation",
  unknown: "Request a fresh, complete schedule, run and card snapshot",
  pending: "Wait for confirmation",
};
function read(f: Frame) {
  const row = f.archive ? asOf(f.receipt, f.slate, f.now) : null;
  // Historical absence is actionable only under an independent, contemporaneous
  // completeness attestation. The retained SQL projection never supplies it.
  if (
    f.archive &&
    (!row || row.scan !== "complete" || !covered(row) || row.posts.length)
  )
    return;
  const parsed = schema.safeParse(
    row ? { ...row, complete: true, refreshed: true } : f.receipt,
  );
  if (
    !parsed.success ||
    parsed.data.slate !== f.slate ||
    !z.iso.datetime().safeParse(f.now)
  )
    return;
  const r = parsed.data;
  const byId = new Map(r.posts.map((p) => [p.id, p]));
  if (r.posts.some((p) => digest(byId.get(p.id)) !== digest(p))) return;
  return { ...r, posts: [...byId.values()] };
}
function classify(f: Frame, rule: Rule): Status {
  const r = read(f);
  if (!r) return "unknown";
  const report = assessPublication(r, new Date(f.now), "read-only source");
  const e = report.evidence;
  if (
    !e.scheduleFresh ||
    !e.eligibilityFresh ||
    !e.eligibleGames ||
    !report.deadline ||
    !r.journal ||
    !r.runs.length ||
    r.runs.some((x) => !x.completedAt)
  )
    return "unknown";
  const deadline = Date.parse(report.deadline);
  if (r.posts.length === 2) {
    const j = r.journal;
    // Recheck each card separately. The existing monitor intentionally rejects non-unique markers.
    if (
      j.status !== "POSTED" ||
      !r.posts.some((p) => p.id === j.postId) ||
      !r.posts.every((p) => {
        if (p.id !== j.postId)
          return (
            p.dealer &&
            p.contentMatches &&
            z.iso.datetime({ offset: true }).safeParse(p.publishedAt).success &&
            Date.parse(p.publishedAt) <= Date.parse(r.checkedAt) &&
            new Intl.DateTimeFormat("en-CA", {
              timeZone: "America/New_York",
            }).format(Date.parse(p.publishedAt)) === r.slate
          );
        const one = assessPublication(
          { ...r, posts: [p] },
          new Date(f.now),
          "read-only source",
        );
        return (
          one.status === "PUBLISHED" && !one.evidence.integrityWarnings.length
        );
      })
    )
      return "unknown";
    return "duplicate";
  }
  if (e.integrityWarnings.length) return "unknown";
  if (e.skipAssessment === "verified_expected") return "held";
  if (r.posts.length)
    return report.status === "PUBLISHED" && r.journal.status === "POSTED"
      ? Date.parse(r.posts[0].publishedAt) > deadline
        ? "late"
        : "on time"
      : "unknown";
  // A first-slot observation cannot declare the daily publication missing.
  const early = f.archive && Date.parse(r.checkedAt) < deadline - 15 * minute;
  if (
    !["FAILED", "WAITING"].includes(r.journal.status) ||
    r.journal.postId ||
    !r.runs.some(
      (x) =>
        Date.parse(x.startedAt) >= deadline - (early ? 75 : 15) * minute &&
        Date.parse(x.startedAt) <= Date.parse(r.journal!.observedAt),
    )
  )
    return "unknown";
  const delay =
    rule === "all-fast" ||
    (rule === "failure-fast" && r.journal.status === "FAILED")
      ? 0
      : 10;
  return Date.parse(r.checkedAt) >= deadline + delay * minute
    ? "missing"
    : "pending";
}

export function investigate(f: Frame, rule: Rule) {
  const retained = f.archive ? asOf(f.receipt, f.slate, f.now) : null;
  const status = retained?.posts.length
      ? positive(retained)
      : classify(f, rule),
    r = read(f);
  return {
    id: "nba-threes:" + f.slate,
    job,
    rule,
    asOf: f.now,
    deadline: f.slate + "T15:35:00Z",
    sourceHash: f.archive ? digest([f.slate, f.now, retained]) : digest(f),
    retained,
    sources: [...sources],
    receipt: r ?? null,
    status,
    cause: cause(status, r),
    investigator:
      status === "duplicate"
        ? "record reconciliation"
        : "publication verification",
    next: instructions[status],
  };
}
export type Packet = ReturnType<typeof investigate>;

// Independent arithmetic over the original rows, without using the monitor or investigator's classification.
export function verify(f: Frame, p: Packet, rule: Rule) {
  const original = f.archive ? asOf(f.receipt, f.slate, f.now) : null;
  if (digest(p.retained) !== digest(original)) return "rejected";
  const r = read(f),
    now = Date.parse(f.now);
  if (
    p.cause !== cause(p.status, r) ||
    digest(p.sources) !== digest(sources) ||
    p.investigator !==
      (p.status === "duplicate"
        ? "record reconciliation"
        : "publication verification")
  )
    return "rejected";
  if (
    p.sourceHash !==
      (f.archive ? digest([f.slate, f.now, original]) : digest(f)) ||
    p.id !== "nba-threes:" + f.slate ||
    p.rule !== rule ||
    p.job !== job ||
    digest(p.receipt) !== digest(r ?? null) ||
    p.next !== instructions[p.status] ||
    p.asOf !== f.now ||
    p.deadline !== f.slate + "T15:35:00Z"
  )
    return "rejected";
  if (original?.posts.length)
    return checkPositive(f.receipt, f.slate, f.now, p.status);
  if (
    !r ||
    !r.journal ||
    !r.runs.length ||
    !r.schedule?.active ||
    !r.scheduleFeedAt ||
    !r.eligibleGames
  )
    return "returned";
  const j = r.journal,
    s = Date.parse(r.checkedAt),
    at = Date.parse(j.observedAt),
    feed = Date.parse(r.scheduleFeedAt);
  const tick = Date.parse(r.slate + "T15:20:00Z"),
    limit = tick + 900000;
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
  });
  const valid = (t: number) =>
    Number.isFinite(t) && t <= s && day.format(t) === r.slate;
  if (
    !Number.isFinite(now) ||
    !valid(s) ||
    day.format(now) !== r.slate ||
    now < s ||
    now - s > minute ||
    !valid(feed) ||
    s - feed > 30 * minute ||
    !valid(at) ||
    j.slate !== r.slate ||
    r.schedule.expression !== "20 14,15 * * *" ||
    !["GMT", "UTC", "Etc/UTC"].includes(r.schedule.timezone)
  )
    return "returned";
  const slots = new Set<number>();
  for (const run of r.runs) {
    const a = Date.parse(run.startedAt),
      b = Date.parse(run.completedAt ?? "");
    const slot = [tick, tick - 3600000].find((t) => a >= t && a < t + 900000);
    if (
      !slot ||
      slots.has(slot) ||
      !valid(b) ||
      a > b ||
      !["failed", "succeeded"].includes(run.status)
    )
      return "returned";
    slots.add(slot);
  }
  let result: Status;
  if (r.posts.length) {
    if (
      j.status !== "POSTED" ||
      !r.posts.some((x) => x.id === j.postId) ||
      r.posts.some(
        (x) =>
          !x.contentMatches ||
          !x.dealer ||
          !valid(Date.parse(x.publishedAt)) ||
          (x.id === j.postId && Date.parse(x.publishedAt) > at),
      )
    )
      return "returned";
    result =
      r.posts.length > 1
        ? "duplicate"
        : Date.parse(r.posts[0].publishedAt) <= limit
          ? "on time"
          : "late";
  } else {
    const last = [...r.runs].sort(
      (a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt),
    )[0];
    if (j.postId || at < Date.parse(last.startedAt)) return "returned";
    if (
      j.status === "SKIPPED" &&
      j.skipPublisherVerified &&
      j.skipReason === "insufficient_player_history" &&
      last.status === "succeeded" &&
      at <= Date.parse(last.completedAt!)
    )
      result = "held";
    else if (
      (slots.has(tick) ||
        (f.archive && s < tick && slots.has(tick - 3600000))) &&
      (j.status === "FAILED" || j.status === "WAITING")
    ) {
      const wait =
        rule === "confirm" ||
        (rule === "failure-fast" && j.status === "WAITING");
      result = s - limit >= (wait ? 600000 : 0) ? "missing" : "pending";
    } else return "returned";
  }
  return result === p.status ? "verified" : "rejected";
}

export function reviewFrame(f: Frame, rule: Rule) {
  const packet = investigate(structuredClone(f), rule);
  const review = verify(structuredClone(f), packet, rule);
  return { packet, review } as const;
}

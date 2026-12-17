import { z } from "zod";
import { evidenceSchema } from "../../src/lib/nba-publication-intelligence";
import { matchesDealerCard } from "../../src/lib/nba-publication-monitor";
import type { Status } from "./observe";

const instant = z.iso.datetime({ offset: true });
const key = z.string().regex(/^[0-9a-f]{64}$/);
const run = evidenceSchema.shape.runs.element.extend({
  attemptId: z.string().regex(/^\d+$/),
  startedAt: instant,
  completedAt: instant.nullable(),
});
const card = evidenceSchema.shape.posts.element.extend({
  id: key,
  publishedAt: instant,
});
const journal = evidenceSchema.shape.journal
  .unwrap()
  .extend({ postId: key.nullable(), observedAt: instant });
export const capture = evidenceSchema.extend({
  job: z.literal("nba-threes-post"),
  jobId: z.string().regex(/^\d+$/),
  checkedAt: instant,
  runs: z.array(run).max(33),
  attemptCount: z.number().int().nonnegative(),
  posts: z.array(card).max(33),
  postCount: z.number().int().nonnegative(),
  journal: journal.nullable(),
  scheduleFeedAt: instant.nullable(),
  scan: z.enum(["retained", "incomplete", "complete"]),
});
type Row = z.infer<typeof capture>;
const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
// Retain PostgreSQL microseconds at availability and deadline boundaries.
export function micros(value: string) {
  const fraction = value.match(/\.(\d+)/)?.[1] ?? "";
  if (fraction.length > 6 || !instant.safeParse(value).success) return NaN;
  return Date.parse(value) * 1000 + Number(fraction.padEnd(6, "0").slice(3));
}
function unique<T>(rows: T[], id: (x: T) => string) {
  const seen = new Map<string, T>();
  for (const row of rows) {
    const previous = seen.get(id(row));
    if (previous && JSON.stringify(previous) !== JSON.stringify(row))
      return null;
    seen.set(id(row), row);
  }
  return [...seen.values()];
}
// Each export is atomic. An old journal timestamp is not an availability timestamp.
// Discard future batches before looking at their contents, even for error messages.
export function asOf(input: unknown, slate: string, now: string) {
  const cutoff = micros(now);
  if (
    !Number.isSafeInteger(cutoff) ||
    !z.iso.date().safeParse(slate).success ||
    !Array.isArray(input)
  )
    return null;
  let latest: Row | null = null,
    at = -Infinity;
  const visibleRuns: Row["runs"] = [];
  const arrivals = new Map<number, string>();
  let jobId: string | undefined;
  for (const item of input) {
    const header = z
      .object({ snapshot: z.object({ slate: z.string(), checkedAt: instant }) })
      .safeParse(item);
    if (!header.success) return null;
    if (header.data.snapshot.slate !== slate) continue;
    const arrival = micros(header.data.snapshot.checkedAt);
    if (!Number.isSafeInteger(arrival)) return null;
    if (arrival > cutoff) continue;
    const parsed = capture.safeParse(item.snapshot);
    if (!parsed.success) return null;
    const row = parsed.data;
    if (jobId !== undefined && jobId !== row.jobId) return null;
    jobId = row.jobId;
    if (arrivals.has(arrival) && arrivals.get(arrival) !== JSON.stringify(row))
      return null;
    arrivals.set(arrival, JSON.stringify(row));
    if (
      unique(row.runs, (x) => x.attemptId)?.length !== row.attemptCount ||
      row.runs.some((a) => !a.completedAt || micros(a.completedAt) > arrival)
    )
      return null;
    visibleRuns.push(...row.runs);
    if (arrival > at) {
      latest = row;
      at = arrival;
    }
  }
  if (!latest) return null;
  const r = latest;
  const runs = unique(visibleRuns, (x) => x.attemptId),
    posts = unique(r.posts, (x) => x.id);
  if (
    !runs ||
    !posts ||
    posts.length !== r.postCount ||
    runs.length > 32 ||
    posts.length > 32 ||
    (r.journal && r.journal.slate !== slate)
  )
    return null;
  const visible = (v: string) =>
    micros(v) <= at && day.format(Date.parse(v)) === slate;
  if (
    runs.some(
      (x) =>
        !visible(x.startedAt) ||
        !x.completedAt ||
        !visible(x.completedAt) ||
        micros(x.startedAt) > micros(x.completedAt),
    ) ||
    posts.some((x) => !visible(x.publishedAt)) ||
    (r.journal && !visible(r.journal.observedAt)) ||
    (r.scheduleFeedAt && !visible(r.scheduleFeedAt))
  )
    return null;
  return {
    ...r,
    attemptCount: runs.length,
    runs: runs.sort((a, b) => micros(a.startedAt) - micros(b.startedAt)),
    posts: posts.sort((a, b) => a.id.localeCompare(b.id)),
  };
}
export type Observation = NonNullable<ReturnType<typeof asOf>>;
export function covered(r: Observation) {
  const end = micros(r.slate + "T15:20:00Z");
  const starts = r.runs.map((x) => micros(x.startedAt));
  return (
    r.scan !== "incomplete" &&
    r.schedule?.active &&
    r.schedule.expression === "20 14,15 * * *" &&
    ["GMT", "UTC", "Etc/UTC"].includes(r.schedule.timezone) &&
    r.runs.every((x) => ["succeeded", "failed"].includes(x.status)) &&
    [end - 3600000000, end].every((slot) =>
      starts.some((t) => t >= slot && t < slot + 900000000),
    )
  );
}
export function positive(r: Observation): Status {
  const j = r.journal;
  if (!covered(r) || !j || !r.posts.every((x) => x.dealer && x.contentMatches))
    return "unknown";
  const post = r.posts.find((p) => p.id === j.postId);
  if (
    !post ||
    !matchesDealerCard(r.slate, j, {
      id: post.id,
      slate: r.slate,
      author: "TheDealer",
      kind: "nba-threes",
      publishedAt: post.publishedAt,
    }) ||
    micros(post.publishedAt) > micros(j.observedAt)
  )
    return "unknown";
  if (r.posts.length > 1) return "duplicate";
  return micros(post.publishedAt) > micros(r.slate + "T15:35:00Z")
    ? "late"
    : "on time";
}
// Read the source again and check the two scheduled slots independently.
export function checkPositive(
  raw: unknown,
  slate: string,
  now: string,
  claim: Status,
) {
  const r = asOf(raw, slate, now);
  if (
    !r ||
    r.scan === "incomplete" ||
    r.journal?.status !== "POSTED" ||
    !r.journal.postId ||
    !r.schedule?.active ||
    r.schedule.expression !== "20 14,15 * * *" ||
    !["UTC", "GMT", "Etc/UTC"].includes(r.schedule.timezone)
  )
    return "returned";
  const slots = new Set<number>();
  const base = Date.parse(slate + "T14:20:00Z");
  for (const a of r.runs) {
    if (a.status !== "succeeded" && a.status !== "failed") return "returned";
    const delta = Date.parse(a.startedAt) - base;
    if (delta >= 0 && delta % 3600000 < 900000)
      slots.add(Math.floor(delta / 3600000));
  }
  if (!slots.has(0) || !slots.has(1)) return "returned";
  const published = r.posts.find((x) => x.id === r.journal?.postId);
  if (
    !published ||
    r.posts.some((x) => !x.dealer || !x.contentMatches) ||
    micros(published.publishedAt) > micros(r.journal.observedAt)
  )
    return "returned";
  const expected =
    r.postCount > 1
      ? "duplicate"
      : micros(published.publishedAt) > (base + 75 * 60000) * 1000
        ? "late"
        : "on time";
  return expected === claim ? "verified" : "rejected";
}

import { isDeepStrictEqual } from "node:util";
import { micros } from "./archive";
import { one, sources, type Snapshot, type inspect } from "./proof";

// Separate receipt read. Compare unaggregated facts by native identity, not the
// adapter's projection hashes, row order, summary counts or job color.
function index<T>(items: T[], key: (t: T) => string) {
  const map = new Map<string, T>();
  for (const item of items) {
    const id = key(item);
    if (map.has(id) && !isDeepStrictEqual(item, map.get(id))) return null;
    map.set(id, item);
  }
  return map;
}
function records(s: Snapshot) {
  const attempts = index(s.runs, (x) => x.attemptId);
  const posts = index(s.posts, (x) => x.id);
  if (
    !attempts ||
    !posts ||
    attempts.size !== s.attemptCount ||
    posts.size !== s.postCount
  )
    return;
  return {
    job: s.job,
    id: s.jobId,
    slate: s.slate,
    checked: s.checkedAt,
    schedule: s.schedule,
    attempts,
    games: s.eligibleGames,
    feed: s.scheduleFeedAt,
    journal: s.journal,
    posts,
  };
}
export function reconcile(
  report: ReturnType<typeof inspect>,
  original: unknown,
) {
  if (report.conflict) return "disagree";
  const parsed = one.safeParse(original);
  if (
    !parsed.success ||
    !report.row ||
    report.row.scan !== "complete" ||
    parsed.data[0].snapshot.scan !== "complete" ||
    [report.row, parsed.data[0].snapshot].some(
      (r) => r.posts.length > 32 || r.runs.length > 32,
    )
  )
    return "unknown";
  const expected = records(parsed.data[0].snapshot);
  if (!expected || !isDeepStrictEqual(expected, records(report.row)))
    return "disagree";
  for (const source of sources) {
    const mark = report.through[source];
    if (!mark) continue;
    const seal = report.seals[source]?.body;
    if (
      !seal ||
      seal.through !== mark ||
      micros(mark) > micros(expected.checked)
    )
      return "disagree";
  }
  const post = expected.posts.get(expected.journal?.postId ?? "");
  if (
    expected.journal?.status === "POSTED" &&
    (!post ||
      !post.dealer ||
      !post.contentMatches ||
      micros(post.publishedAt) > micros(expected.journal.observedAt))
  )
    return "disagree";
  if (expected.posts.size && expected.journal?.status !== "POSTED")
    return "disagree";
  return sources.every((s) => report.through[s]) ? "agree" : "unknown";
}

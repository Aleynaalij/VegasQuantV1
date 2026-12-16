import { job, type Frame, type Snapshot } from "./observe";
type Kind = "held" | "failed" | "waiting" | "double" | number;
export function frame(day: string, kind: Kind, elapsed = 30): Frame {
  const at = (minutes: number) =>
    new Date(Date.parse(day + "T15:20:00Z") + minutes * 60000).toISOString();
  const posted =
    typeof kind === "number" ? kind : kind === "double" ? 2 : Infinity;
  const posts =
    elapsed < posted
      ? []
      : Array.from({ length: kind === "double" ? 2 : 1 }, (_, i) => ({
          id: "00000000-0000-4000-8000-" + day.replaceAll("-", "") + "000" + i,
          dealer: true,
          contentMatches: true,
          publishedAt: at(posted),
        }));
  const receipt: Snapshot = {
    job,
    complete: true,
    refreshed: true,
    slate: day,
    checkedAt: at(elapsed),
    scheduleFeedAt: at(elapsed - 1),
    eligibleGames: 4,
    schedule: { active: true, timezone: "GMT", expression: "20 14,15 * * *" },
    runs: [{ startedAt: at(0), completedAt: at(1), status: "succeeded" }],
    posts,
    journal: {
      slate: day,
      observedAt: at(posts.length ? posted : 1),
      postId: posts[0]?.id ?? null,
      status: posts.length
        ? "POSTED"
        : kind === "held"
          ? "SKIPPED"
          : kind === "failed"
            ? "FAILED"
            : "WAITING",
      ...(kind === "held"
        ? {
            skipReason: "insufficient_player_history",
            skipPublisherVerified: true,
          }
        : {}),
    },
  };
  return { slate: day, now: at(elapsed), receipt };
}
export function shift() {
  const stale = frame("2026-12-06", "failed");
  stale.now = "2026-12-06T15:55:00Z";
  return [
    frame("2026-12-01", 3),
    frame("2026-12-02", "held"),
    frame("2026-12-03", 22),
    frame("2026-12-04", "failed"),
    frame("2026-12-05", "double"),
    stale,
  ];
}
// Labels are fixed independently of the rule. A delayed recovery isn't a missed publication.
export function corpus(month: "09" | "10") {
  const kinds: Kind[] =
    month === "09"
      ? ["failed", "failed", 3, 22, "held", "double"]
      : ["held", 16, 9, "failed", "double", 24, "failed", "failed"];
  return kinds.map((k, i) => ({
    missed: k === "failed",
    samples: [15, 20, 25, 30].map((t) =>
      frame("2026-" + month + "-0" + (i + 1), k, t),
    ),
  }));
}

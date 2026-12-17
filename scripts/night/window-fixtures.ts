// Disposable inputs only. No November export or hosted client is used.
import { WindowLog } from "./window";
import { capture } from "./archive";
import type { z } from "zod";

export const slate = "2026-12-01";
export const at = (time: string) => slate + "T" + time + "Z";
export const marks = (t: string) => ({
  schedule: t,
  attempts: t,
  journal: t,
  posts: t,
  eligibility: t,
});
export function sample(
  time: string,
  post?: string,
  day = slate,
): z.infer<typeof capture> {
  const stamp = (t: string) => day + "T" + t + "Z";
  const first = time < "15:20:00";
  const id = "a".repeat(64);
  return {
    job: "nba-threes-post",
    jobId: "18",
    slate: day,
    schedule: { active: true, expression: "20 14,15 * * *", timezone: "GMT" },
    checkedAt: stamp(time),
    eligibleGames: 2,
    scheduleFeedAt: stamp(time),
    scan: "complete",
    runs: [
      {
        attemptId: "1",
        startedAt: stamp("14:20:00"),
        completedAt: stamp("14:20:04"),
        status: "failed" as const,
      },
      ...(first
        ? []
        : [
            {
              attemptId: "2",
              startedAt: stamp("15:20:00"),
              completedAt: stamp("15:20:05"),
              status: "succeeded" as const,
            },
          ]),
    ],
    attemptCount: first ? 1 : 2,
    journal: {
      slate: day,
      observedAt: stamp(post ?? (first ? "14:20:02" : "15:20:03")),
      status: post ? "POSTED" : "WAITING",
      postId: post ? id : null,
    },
    posts: post
      ? [{ id, publishedAt: stamp(post), dealer: true, contentMatches: true }]
      : [],
    postCount: post ? 1 : 0,
  };
}

export async function exercise() {
  const log = new WindowLog(":memory:");
  const scenarios = [
    "recovered",
    "absent",
    "incomplete",
    "on time",
    "duplicate",
  ] as const;
  const summaries = [];
  try {
    for (const [index, scenario] of scenarios.entries()) {
      const day = "2026-12-0" + (index + 1);
      for (const [point, clock] of [
        ["first", "14:35"],
        ["deadline", "15:35"],
        ["confirmation", "15:45"],
        ["close", "16:05"],
      ] as const) {
        const card =
          point !== "first" &&
          (scenario === "on time" || scenario === "duplicate")
            ? "15:20:03"
            : point === "close" &&
                (scenario === "recovered" || scenario === "incomplete")
              ? "15:55:00"
              : undefined;
        const snapshot = sample(clock + ":02", card, day);
        if (card && scenario === "duplicate") {
          snapshot.posts.push({ ...snapshot.posts[0], id: "b".repeat(64) });
          snapshot.postCount = 2;
        }
        const through = marks(snapshot.checkedAt);
        if (scenario === "incomplete" && point === "deadline")
          through.posts = day + "T15:34:59Z";
        await log.collect(
          day,
          point,
          async () => ({ rows: [{ snapshot }], through }),
          () => day + "T" + clock + ":05Z",
        );
      }
      const result = log.replay(day, day + "T16:06:00Z");
      summaries.push({
        scenario,
        id: result.id,
        outcome: result.outcome,
        confirmedAt: result.confirmedAt,
        detectionSeconds: result.detectionSeconds,
        covered: result.covered,
        checkpoints: result.views.map((v) => ({
          point: v.point,
          availableAt: v.entry?.availableAt,
          status: v.view?.status ?? "unknown",
          state: v.state,
        })),
      });
    }
    return summaries;
  } finally {
    log.close();
  }
}

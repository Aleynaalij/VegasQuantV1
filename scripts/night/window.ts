import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { capture, micros } from "./archive";
import { observation } from "./history";

export const points = {
  first: "14:35:00",
  deadline: "15:35:00",
  confirmation: "15:45:00",
  close: "16:05:00",
} as const;
type Point = keyof typeof points;
const names = Object.keys(points) as Point[];
const target = (slate: string, point: Point) =>
  slate + "T" + points[point] + "Z";
const tolerance = 60_000_000; // microseconds, inclusive
const instant = z.iso.datetime({ offset: true }).nullable();
const coverage = z.object({
  schedule: instant,
  eligibility: instant,
  attempts: instant,
  journal: instant,
  posts: instant,
});
// The reader must independently attest the high-water marks of its inputs.
// No connection, credentials, arbitrary SQL or scheduler are configured here.
export type Reader = (
  statement: string,
  signal: AbortSignal,
) => Promise<{
  rows: unknown[];
  through: z.infer<typeof coverage>;
}>;
const query = readFileSync("scripts/night/observation.sql", "utf8");
const empty = {
  schedule: null,
  eligibility: null,
  attempts: null,
  journal: null,
  posts: null,
};
type Entry = {
  point: Point;
  due: string;
  availableAt: string;
  through: z.infer<typeof coverage>;
  snapshot: z.infer<typeof capture> | null;
};

function evaluate(entry: Entry) {
  const { due, availableAt, snapshot, through } = entry;
  const tick = micros(due);
  const lag = micros(availableAt) - tick;
  if (lag < 0 || lag > tolerance) return "outside window";
  if (!snapshot || snapshot.scan !== "complete") return "incomplete scan";
  const scan = micros(snapshot.checkedAt);
  if (!(tick <= scan && scan <= micros(availableAt)))
    return "invalid scan clock";
  if (
    !Object.values(through).every(
      (t) => t && micros(t) >= tick && micros(t) <= scan,
    )
  )
    return "coverage gap";
  const feed = snapshot.scheduleFeedAt;
  if (
    !feed ||
    !snapshot.eligibleGames ||
    !(scan - micros(feed) >= 0 && scan - micros(feed) <= 30 * 60_000_000)
  )
    return "eligibility unverified";
  return "covered";
}

// Only the local audit file is writable. First committed observation wins on restart.
export class WindowLog {
  private db: DatabaseSync;
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(
      "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS observations (slate TEXT, point TEXT, body TEXT NOT NULL, PRIMARY KEY(slate, point))",
    );
  }
  close() {
    this.db.close();
  }
  private get(slate: string, point: Point): Entry | undefined {
    const row = this.db
      .prepare("SELECT body FROM observations WHERE slate=? AND point=?")
      .get(slate, point);
    return row ? JSON.parse(String((row as { body: string }).body)) : undefined;
  }
  async collect(
    slate: string,
    point: Point,
    read: Reader,
    clock = () => new Date().toISOString(),
  ) {
    z.iso.date().parse(slate);
    if (!names.includes(point)) throw Error("Unknown checkpoint");
    if (this.get(slate, point)) return;
    const due = target(slate, point);
    const offset = micros(clock()) - micros(due);
    if (!(offset >= 0 && offset <= tolerance))
      throw Error("Outside capture interval");
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      Math.ceil((tolerance - offset) / 1000) + 1,
    );
    const result = await Promise.race([
      Promise.resolve().then(() => read(query, controller.signal)),
      new Promise<null>((resolve) =>
        controller.signal.addEventListener("abort", () => resolve(null), {
          once: true,
        }),
      ),
    ])
      .catch(() => null)
      .finally(() => clearTimeout(timeout));
    const availableAt = clock();
    if (!Number.isSafeInteger(micros(availableAt)))
      throw Error("Invalid clock");
    const row = z
      .tuple([z.object({ snapshot: capture })])
      .safeParse(result?.rows);
    const marks = coverage.safeParse(result?.through);
    const snapshot =
      row.success && row.data[0].snapshot.slate === slate
        ? { ...row.data[0].snapshot, availableAt }
        : null;
    const entry: Entry = {
      point,
      due,
      availableAt,
      through: marks.success ? marks.data : empty,
      snapshot,
    };
    this.db
      .prepare("INSERT OR IGNORE INTO observations VALUES (?,?,?)")
      .run(slate, point, JSON.stringify(entry));
  }

  replay(slate: string, asOf: string) {
    z.iso.date().parse(slate);
    const cutoff = micros(asOf);
    if (!Number.isSafeInteger(cutoff)) throw Error("Invalid cutoff");
    const rows: { snapshot: z.infer<typeof capture> }[] = [];
    // Unlike retained fragments, these reads claim a complete day-to-date scan.
    // A disappearing attempt or card is a source contradiction, not absence.
    let conflict = false;
    const views = names.map((point) => {
      const due = target(slate, point);
      const record = this.get(slate, point);
      const entry =
        record && micros(record.availableAt) <= cutoff ? record : null;
      const state = entry
        ? evaluate(entry)
        : cutoff > micros(due) + tolerance
          ? "no scan"
          : "awaiting scan";
      const base = { point, due, state, entry };
      if (!entry?.snapshot || state !== "covered")
        return { ...base, view: null };
      const current = entry.snapshot;
      const prior = rows.at(-1)?.snapshot;
      if (
        prior &&
        (prior.runs.some(
          (a) => !current.runs.some((b) => b.attemptId === a.attemptId),
        ) ||
          prior.posts.some(
            (a) =>
              !current.posts.some(
                (b) => b.id === a.id && b.publishedAt === a.publishedAt,
              ),
          ) ||
          current.posts.some(
            (b) =>
              !prior.posts.some((a) => a.id === b.id) &&
              micros(b.publishedAt) <= micros(prior.checkedAt),
          ))
      )
        conflict = true;

      // Only batches already received by this particular checkpoint are visible.
      rows.push({ snapshot: entry.snapshot });
      const view = observation(rows, slate, entry.availableAt);
      // Preserve independently verified duplicates even if one appeared in a
      // backfill. The conflicting checkpoint still cannot certify absence.
      if (conflict)
        return {
          ...base,
          state: "source conflict",
          view: view.status === "duplicate" ? view : null,
        };
      return { ...base, view };
    });
    const [, deadline, confirmation, close] = views;
    const missed =
      deadline.view?.status === "pending" &&
      confirmation.view?.status === "missing";
    const last = close.view;
    const card = last?.evidence?.posts.find(
      (p) => p.id === last.evidence?.journal?.postId,
    );
    const recovered =
      missed &&
      last?.status === "late" &&
      card &&
      micros(card.publishedAt) >
        micros(confirmation.entry!.snapshot!.checkedAt);
    const outcome = conflict
      ? "unknown"
      : recovered
        ? "confirmed miss, recovered"
        : missed && last?.status === "missing"
          ? "confirmed miss, absent through close"
          : last?.status === "late"
            ? "late card, recovery unverified"
            : last?.status === "missing"
              ? "absence at close, deadline unverified"
              : (last?.status ?? "unknown");
    return {
      id: "nba-threes:" + slate,
      asOf,
      views,
      outcome,
      confirmedAt: missed && !conflict ? confirmation.entry!.availableAt : null,
      detectionSeconds:
        missed && !conflict
          ? (micros(confirmation.entry!.availableAt) - micros(deadline.due)) /
            1e6
          : null,
      covered: views.filter(
        (v) => v.state === "covered" && v.view?.review === "verified",
      ).length,
    };
  }
}

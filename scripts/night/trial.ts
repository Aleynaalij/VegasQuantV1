import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { digest } from "./observe";
import { micros } from "./archive";
import { inspect, one, sources, type Trust } from "./proof";
import { reconcile } from "./reconcile";
import { WindowLog, points } from "./window";

const select = readFileSync("scripts/night/observation.sql", "utf8");
type Point = keyof typeof points;
export type Ports = {
  isolated: () => boolean;
  readOnly: () => boolean;
  read: (
    statement: string,
    signal: AbortSignal,
  ) => Promise<{ rows: unknown; seals?: unknown }>;
  originals: (
    slate: string,
    due: string,
    signal: AbortSignal,
  ) => Promise<unknown>;
};
type Item = { slate: string; point: Point; due: string };
type Entry = Item & {
  received: string;
  result: ReturnType<typeof inspect>;
  review: ReturnType<typeof reconcile>;
  original: unknown;
};
function plan(first: string) {
  z.iso.date().parse(first);
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(Date.parse(first) + i * 86400000)
      .toISOString()
      .slice(0, 10);
    return (Object.keys(points) as Point[]).map((point) => ({
      slate: day,
      point,
      due: day + "T" + points[point] + "Z",
    }));
  }).flat();
}
function boundary(p: Ports) {
  try {
    if (p.isolated() !== true) return "lost isolation";
    if (p.readOnly() !== true) return "unauthorized capability";
    return null;
  } catch {
    return "unverified boundary";
  }
}

// Disposable local audit only. One operator invocation per checkpoint.
// No network clients, hosted bindings, timers for future points or retry loop.
export class Trial {
  private db: DatabaseSync;
  private schedule: Item[];
  constructor(
    file: string,
    first: string,
    private trust: Trust,
  ) {
    this.schedule = plan(first);
    this.db = new DatabaseSync(file);
    this.db.exec(
      "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS trial(id INTEGER PRIMARY KEY CHECK(id=1),scope TEXT,halt TEXT,haltedAt TEXT); CREATE TABLE IF NOT EXISTS readings(due TEXT PRIMARY KEY,body TEXT NOT NULL)",
    );
    const scope = digest([
      first,
      trust.lane,
      trust.lane === "synthetic"
        ? sources.map((s) =>
            trust.keys[s].export({ type: "spki", format: "pem" }),
          )
        : null,
    ]);
    this.db
      .prepare("INSERT OR IGNORE INTO trial VALUES(1,?,NULL,NULL)")
      .run(scope);
    if (!this.db.prepare("SELECT id FROM trial WHERE scope=?").get(scope)) {
      this.db.close();
      throw Error("Different trial scope");
    }
  }
  close() {
    this.db.close();
  }
  private halt(reason: string, at: string) {
    this.db
      .prepare("UPDATE trial SET halt=?,haltedAt=? WHERE halt IS NULL")
      .run(reason, at);
  }
  get stopped() {
    return (
      this.db.prepare("SELECT halt FROM trial").get() as { halt: string | null }
    ).halt;
  }
  private entries() {
    return this.db
      .prepare("SELECT body FROM readings ORDER BY due")
      .all()
      .map((x) => JSON.parse((x as { body: string }).body) as Entry);
  }
  async observe(
    p: Ports,
    clock = () => new Date().toISOString(),
    cancel?: AbortSignal,
  ) {
    if (this.stopped) return;
    const error = boundary(p);
    if (error) {
      this.halt(error, clock());
      return;
    }
    const started = clock();
    const now = micros(started);
    if (!Number.isSafeInteger(now)) throw Error("Invalid observation time");
    // A crash between logging a receipt and updating halt must not allow another read.
    const previous = this.entries();
    if (previous.length) {
      const last = previous.at(-1)!;
      if (micros(last.received) > now) {
        this.halt("clock disagreement", started);
        return;
      }
      const reconstructed = await this.replay(started);
      if (reconstructed.stop) {
        this.halt(reconstructed.stop, started);
        return;
      }
    }
    for (const item of this.schedule.slice(previous.length)) {
      const delta = now - micros(item.due);
      if (delta < 0 || this.stopped) return;
      const controller = new AbortController();
      const abort = () => controller.abort();
      let row: unknown, seals: unknown, original: unknown;
      if (delta <= 60_000_000 && !cancel?.aborted) {
        cancel?.addEventListener("abort", abort, { once: true });
        const timer = setTimeout(
          abort,
          Math.ceil((60_000_000 - delta) / 1000) + 1,
        );
        try {
          const interrupted = new Promise<null>((resolve) =>
            controller.signal.addEventListener("abort", () => resolve(null), {
              once: true,
            }),
          );
          const pair = await Promise.race([
            Promise.all([
              p.read(select, controller.signal),
              p
                .originals(item.slate, item.due, controller.signal)
                .catch(() => null),
            ]),
            interrupted,
          ]);
          if (pair && !controller.signal.aborted) {
            row = pair[0].rows;
            seals = pair[0].seals;
            original = pair[1];
          }
        } catch {
          /* Failed reads carry no evidence. */
        } finally {
          clearTimeout(timer);
          cancel?.removeEventListener("abort", abort);
          abort();
        }
      }
      const received = clock();
      if (!(micros(received) >= now)) {
        this.halt("clock disagreement", started);
        return;
      }
      const lost = boundary(p);
      if (lost) {
        this.halt(lost, received);
        return;
      }
      const result = inspect(
        { rows: row, seals },
        this.trust,
        item.slate,
        item.due,
        received,
      );
      const review = reconcile(result, original);
      const entry: Entry = {
        ...item,
        received,
        result,
        review,
        original: one.safeParse(original).data ?? null,
      };
      const body = JSON.stringify(entry);
      this.db
        .prepare("INSERT OR IGNORE INTO readings VALUES(?,?)")
        .run(item.due, body);
      const retained = this.db
        .prepare("SELECT body FROM readings WHERE due=?")
        .get(item.due) as { body: string };
      if (retained.body !== body) {
        this.halt("concurrent evidence disagreement", received);
        return;
      }
      const state = await this.replay(received);
      if (state.stop) this.halt(state.stop, received);
      if (delta <= 60_000_000) return;
    }
  }
  async replay(asOf: string) {
    const cutoff = micros(asOf);
    if (!Number.isSafeInteger(cutoff)) throw Error("Invalid cutoff");
    const log = new WindowLog(":memory:");
    const checks = [];
    const slates = new Map<string, ReturnType<WindowLog["replay"]>>();
    let consecutive = 0,
      stop: string | null = null;
    try {
      for (const entry of this.entries()) {
        if (micros(entry.received) > cutoff) continue;
        const { point, slate, due, received, result, original } = entry;
        const checked = inspect(
          {
            rows: result.row ? [{ snapshot: result.row }] : [],
            seals: result.seals,
          },
          this.trust,
          slate,
          due,
          received,
        );
        const review = reconcile(checked, original);
        if (
          entry.review === "disagree" ||
          review === "disagree" ||
          review !== entry.review ||
          digest(checked.through) !== digest(result.through)
        ) {
          stop = "verifier disagreement";
        }
        // Rehydrate Phase 3 from actual recorded arrival, never the target clock.
        if (review === "agree" && !stop) {
          await log.collect(
            slate,
            point,
            async () => ({
              rows: [{ snapshot: checked.row }],
              through: checked.through,
            }),
            () => received,
          );
        }
        const day = log.replay(slate, received);
        slates.set(slate, day);
        const view = day.views.find((x) => x.point === point)!;
        if (
          view.state === "source conflict" ||
          view.view?.review === "rejected"
        )
          stop = "contradictory evidence";
        const verified =
          !stop && review === "agree" && view.view?.review === "verified";
        consecutive = verified ? 0 : consecutive + 1;
        checks.push({
          slate,
          point,
          due,
          received,
          review,
          sources: result.reason,
          through: result.through,
          publication: stop ? "unknown" : checked.publication,
          memberVisibility: result.memberVisibility,
          status: verified ? view.view!.status : "unknown",
        });
        if (!stop && consecutive >= 2)
          stop = "two consecutive incomplete observations";
        if (stop) break;
      }
      const saved = this.db
        .prepare("SELECT halt,haltedAt FROM trial")
        .get() as { halt: string | null; haltedAt: string | null };
      if (saved.haltedAt && micros(saved.haltedAt) <= cutoff) stop = saved.halt;
      const days = [...slates.values()];
      const unknown = checks.filter((c) => c.status === "unknown").length;
      const eligibleVerified = days.filter((d) => d.covered === 4).length;
      return {
        evidenceThresholdMet:
          !stop &&
          checks.length === this.schedule.length &&
          eligibleVerified >= 5,
        lane: this.trust.lane,
        checks,
        stop,
        unknown,
        covered: checks.length - unknown,
        eligibleVerified,
        slates: days.map((d) => ({
          id: d.id,
          outcome: d.outcome,
          detectionSeconds: d.detectionSeconds,
          duplicateDetectionSeconds: duplicateDelay(d),
        })),
      };
    } finally {
      log.close();
    }
  }
}

function duplicateDelay(day: ReturnType<WindowLog["replay"]>) {
  const first = day.views.find(
    (v) => v.state === "covered" && v.view?.status === "duplicate",
  );
  const published = first?.view?.evidence?.posts
    .map((p) => micros(p.publishedAt))
    .sort((a, b) => a - b);
  return first?.entry && published && published.length > 1
    ? (micros(first.entry.availableAt) - published[1]) / 1e6
    : null;
}

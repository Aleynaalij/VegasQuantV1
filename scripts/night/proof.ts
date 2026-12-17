import { verify, type KeyObject } from "node:crypto";
import { z } from "zod";
import { asOf, capture, micros, positive } from "./archive";
import { digest } from "./observe";

export const contracts = {
  schedule: "effective cron configuration history",
  eligibility: "reconciled Eastern season-type-2 game census",
  attempts: "gap-free job attempt ledger including in-flight attempts",
  journal: "append-only publisher dispositions including overwrites",
  posts: "unfiltered Dealer card ledger with deletion and suppression history",
} as const;
export type Source = keyof typeof contracts;
export const sources = Object.keys(contracts) as Source[];
export type Snapshot = z.infer<typeof capture>;
export type Trust =
  | { lane: "synthetic"; keys: Record<Source, KeyObject> }
  | { lane: "approved" };
const time = z.iso.datetime({ offset: true });
export const manifest = z.strictObject({
  source: z.enum(sources as [Source, ...Source[]]),
  contract: z.string().max(120),
  slate: z.iso.date(),
  jobId: z.string().regex(/^\d+$/),
  due: time,
  checkedAt: time,
  through: time,
  total: z.number().int().nonnegative(),
  pages: z.number().int().nonnegative(),
  complete: z.boolean(),
  filtered: z.boolean(),
  deleted: z.boolean(),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
});
const signed = z.strictObject({
  body: manifest,
  signature: z.string().max(128),
});
export type Seals = Partial<Record<Source, z.infer<typeof signed>>>;
export type Bundle = { rows: unknown; seals?: unknown; original?: unknown };
export const one = z.tuple([z.object({ snapshot: capture })]);

// Fixed field order and distinct IDs. Never hash caller-provided free text.
export function projection(r: Snapshot, source: Source) {
  switch (source) {
    case "schedule":
      return [r.job, r.jobId, r.schedule];
    case "eligibility":
      return [r.slate, r.scheduleFeedAt, r.eligibleGames];
    case "attempts":
      return [...new Map(r.runs.map((x) => [x.attemptId, x])).values()].sort(
        (a, b) => a.attemptId.localeCompare(b.attemptId),
      );
    case "journal":
      return r.journal ? [r.journal] : [];
    case "posts":
      return [...new Map(r.posts.map((x) => [x.id, x])).values()].sort((a, b) =>
        a.id.localeCompare(b.id),
      );
  }
}

export function inspect(
  bundle: Bundle,
  trust: Trust,
  slate: string,
  due: string,
  received: string,
) {
  const data = one.safeParse(bundle.rows);
  const row = data.success ? data.data[0].snapshot : null;
  const scan = row ? micros(row.checkedAt) : NaN;
  const end = micros(received),
    point = micros(due);
  const current =
    row &&
    row.slate === slate &&
    point <= scan &&
    scan <= end &&
    end <= point + 60_000_000;
  const evidence = current
    ? asOf([{ snapshot: { ...row, availableAt: received } }], slate, received)
    : null;
  const stored =
    evidence && ["on time", "late", "duplicate"].includes(positive(evidence));
  const through = {} as Record<Source, string | null>;
  const reason = {} as Record<Source, string>;
  const seals: Seals = {};
  let conflict = false;
  const supplied = z
    .partialRecord(z.enum(sources as [Source, ...Source[]]), signed)
    .safeParse(bundle.seals);
  for (const source of sources) {
    through[source] = null;
    const receipt = supplied.success ? supplied.data[source] : undefined;
    if (!row || !current) {
      reason[source] = "invalid or late scan";
      continue;
    }
    if (
      !evidence ||
      row.scan !== "complete" ||
      row.posts.length > 32 ||
      row.runs.length > 32
    ) {
      reason[source] = "partial, overflow or invalid projection";
      continue;
    }
    if (trust.lane !== "synthetic" || !receipt) {
      reason[source] = "missing " + contracts[source];
      continue;
    }
    const b = receipt.body;
    if (
      !verify(
        null,
        Buffer.from(JSON.stringify(b)),
        trust.keys[source],
        Buffer.from(receipt.signature, "base64"),
      ) ||
      b.source !== source ||
      b.contract !== contracts[source] ||
      b.due !== due ||
      b.slate !== slate ||
      b.checkedAt !== row.checkedAt ||
      b.jobId !== row.jobId
    ) {
      conflict = true;
      reason[source] = "issuer or scope disagreement";
      continue;
    }
    seals[source] = receipt;
    if (
      !b.complete ||
      b.filtered ||
      b.deleted ||
      b.pages !== 1 ||
      !(point <= micros(b.through) && micros(b.through) <= scan)
    ) {
      reason[source] = "incomplete, filtered, deleted or stale source";
      continue;
    }
    const records = projection(row, source);
    const count =
      source === "schedule"
        ? 1
        : source === "eligibility"
          ? row.eligibleGames
          : records.length;
    if (count !== b.total || digest(records) !== b.hash) {
      conflict = true;
      reason[source] = "source count or digest disagreement";
      continue;
    }
    if (
      source === "schedule" &&
      (!row.schedule?.active ||
        row.schedule.expression !== "20 14,15 * * *" ||
        !["GMT", "UTC", "Etc/UTC"].includes(row.schedule.timezone))
    ) {
      reason[source] = "unsupported schedule";
      continue;
    }
    if (
      source === "eligibility" &&
      (!row.scheduleFeedAt ||
        !(scan - micros(row.scheduleFeedAt) <= 1_800_000_000))
    ) {
      reason[source] = "stale or missing eligible game feed";
      continue;
    }
    through[source] = b.through;
    reason[source] = "attested";
  }
  return {
    row,
    through,
    reason,
    seals,
    conflict,
    publication: stored ? "stored Dealer card" : "unknown",
    memberVisibility: "unverified",
  };
}

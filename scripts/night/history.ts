import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { reviewFrame } from "./observe";
import { micros } from "./archive";
import { z } from "zod";

export const seal =
  "d38084efabdb5d76197b8f6cbd8a3a0cd624a0f9b772ca6cf5308723da082e65";
export const dates = ["2026-11-11", "2026-11-12", "2026-11-22"] as const;
export function observation(rows: unknown, slate: string, now: string) {
  const { packet, review } = reviewFrame(
    { slate, now, receipt: rows, archive: true },
    "confirm",
  );
  const r = packet.retained;
  const status = review === "verified" ? packet.status : "unknown";
  const post = r?.posts.find((x) => x.id === r.journal?.postId);
  const reason = !r
    ? "No valid capture available by this cutoff"
    : status === "unknown"
      ? "No conclusive receipt pair or complete contemporaneous scan"
      : status === "duplicate"
        ? "Distinct matching Dealer cards"
        : post
          ? "Dealer card and journal agree"
          : "Complete contemporaneous snapshot";
  return {
    id: packet.id,
    asOf: packet.asOf,
    deadline: packet.deadline,
    status,
    review,
    reason,
    cause: packet.cause,
    sourceHash: packet.sourceHash,
    sources: packet.sources,
    evidence: r,
    investigator: packet.investigator,
    next:
      review === "verified" ? packet.next : "Request complete source evidence",
  };
}
// Each cutoff starts from the raw export without access to later conclusions.
export function timeline(rows: unknown, slate: string, cutoff: string) {
  const deadline = slate + "T15:35:00Z";
  if (
    !z.iso.date().safeParse(slate).success ||
    !Number.isSafeInteger(micros(cutoff)) ||
    micros(cutoff) < micros(deadline)
  )
    throw Error("Invalid historical cutoff");
  const first = observation(rows, slate, deadline);
  const confirmation =
    micros(cutoff) >= micros(slate + "T15:45:00Z")
      ? observation(rows, slate, slate + "T15:45:00Z")
      : null;
  const last = observation(rows, slate, cutoff);
  const evidence = last.evidence;
  const posted = evidence?.posts.find((x) => x.id === evidence.journal?.postId);
  const outcome =
    last.status === "late"
      ? confirmation?.status === "missing"
        ? "recovery verified"
        : "late card verified · deadline absence unverified"
      : last.status;
  const ref = "scripts/night/receipts.json#" + slate;
  const line = [
    last.id,
    outcome,
    posted && last.review === "verified" ? posted.publishedAt : "",
    evidence ? "captured " + evidence.checkedAt : "no capture",
    ref,
  ]
    .filter(Boolean)
    .join(" · ");
  return { first, confirmation, last, outcome, line, ref };
}
export function historicalBrief(
  bytes = readFileSync("scripts/night/receipts.json"),
) {
  if (createHash("sha256").update(bytes).digest("hex") !== seal)
    throw Error("Unexpected historical export");
  const rows = JSON.parse(bytes.toString("utf8"));
  const cutoff = rows[0].snapshot.checkedAt;
  const cases = dates.map((day) => timeline(rows, day, cutoff));
  return { seal, cutoff, cases, brief: cases.map((x) => x.line).join("\n") };
}

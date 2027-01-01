import { createHash, verify, type KeyObject } from "node:crypto";

export type Pick = {
  candidateId: string; sport: string; fixtureId: string; subjectId: string;
  market: string; period: string; side: string; line: string;
  book: string; americanOdds: number; quoteObservedAt: string;
  startsAt: string; availabilityVerifiedAt: string;
};
export type Evidence = { role: "MARKET" | "AVAILABILITY" | "MATCHUP"; url: string; retrievedAt: string; sha256: string };
export type Receipt = {
  receiptId: string; fingerprint: string; reviewerId: string; keyId: string;
  verdict: "SUPPORT" | "CHALLENGE" | "HOLD"; reasoning: string;
  evidence: Evidence[]; reviewedAt: string; expiresAt: string; signature: string;
};
export type Context = {
  // Only a trusted server adapter may construct this context.
  enabled?: boolean; publisherId: string; now: string; maxQuoteAgeMs: number;
  maxAvailabilityAgeMs: number; maxReceiptAgeMs: number; maxEvidenceAgeMs: number; availabilityConfirmed: boolean;
  latestFingerprint: string; reviewerKeys: ReadonlyMap<string, { reviewerId: string; publicKey: KeyObject }>;
  consumedReceiptIds: ReadonlySet<string>;
};
const time = (value: string) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) throw Error("timestamp");
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString() !== value.replace(/Z$/, value.includes(".") ? "Z" : ".000Z").replace(/\.(\d{1,2})Z$/, (_, d: string) => "." + d.padEnd(3, "0") + "Z")) throw Error("timestamp");
  return parsed;
};
const atom = (value: string) => {
  if (typeof value !== "string" || !value.length || value !== value.trim() || value.length > 256) throw Error("identity");
  return value;
};
export function fingerprint(pick: Pick): string {
  const { americanOdds, line } = pick;
  if (!Number.isSafeInteger(americanOdds) || Math.abs(americanOdds) < 100) throw Error("price");
  // Canonical decimal (no exponent, leading zero, negative zero, or trailing fractional zeros).
  if (typeof line !== "string" || !/^-?(?:0|[1-9]\d*)(?:\.\d*[1-9])?$/.test(line) || line === "-0") throw Error("line");
  const identity = [pick.candidateId, pick.sport, pick.fixtureId, pick.subjectId, pick.market,
    pick.period, pick.side, line, pick.book].map(atom);
  return createHash("sha256").update(JSON.stringify(["oddsmaker-pick/v1", ...identity,
    americanOdds, time(pick.quoteObservedAt), time(pick.startsAt), time(pick.availabilityVerifiedAt)])).digest("hex");
}
export function receiptBytes(r: Omit<Receipt, "signature">): Buffer {
  if (!["SUPPORT", "CHALLENGE", "HOLD"].includes(r.verdict) || !/^[a-f0-9]{64}$/.test(r.fingerprint)
      || typeof r.reasoning !== "string" || !r.reasoning.trim() || r.reasoning.length > 10000
      || !Array.isArray(r.evidence) || r.evidence.length < 3 || r.evidence.length > 32) throw Error("receipt");
  const sources = r.evidence.map(e => {
    const url = new URL(e.url);
    if (url.protocol !== "https:" || url.username || url.password || !/^[a-f0-9]{64}$/.test(e.sha256)) throw Error("source");
    if (!["MARKET", "AVAILABILITY", "MATCHUP"].includes(e.role)) throw Error("source role");
    url.hash = "";
    return [e.role, url.href, time(e.retrievedAt), e.sha256];
  });
  if (new Set(sources.map(s => s[0])).size !== 3 || new Set(sources.map(s => s[1])).size !== sources.length
      || new Set(sources.map(s => s[3])).size !== sources.length) throw Error("duplicate or missing independent source");
  return Buffer.from(JSON.stringify(["oddsmaker-receipt/v1", atom(r.receiptId), r.fingerprint,
    atom(r.reviewerId), atom(r.keyId), r.verdict, r.reasoning, sources, time(r.reviewedAt), time(r.expiresAt)]));
}
export type Decision = { allow: true; mode: "DISABLED" | "REVIEWED"; receiptId?: string } | { allow: false; reason: string };
export function assess(pick: Pick, receipt: Receipt | undefined, context: Context): Decision {
  if (context.enabled === false) return { allow: true, mode: "DISABLED" };
  if (context.enabled !== true) return { allow: false, reason: "INVALID_MODE" };
  const hold = (reason: string): Decision => ({ allow: false, reason });
  try {
    const now = time(context.now), start = time(pick.startsAt), observed = time(pick.quoteObservedAt);
    const availability = time(pick.availabilityVerifiedAt);
    const limits = [context.maxQuoteAgeMs, context.maxAvailabilityAgeMs, context.maxReceiptAgeMs, context.maxEvidenceAgeMs];
    if (limits.some(n => !Number.isSafeInteger(n) || n <= 0)) return hold("INVALID_POLICY");
    if (now >= start || observed > now || now - observed > context.maxQuoteAgeMs) return hold("CLOSED_OR_STALE_QUOTE");
    if (context.availabilityConfirmed !== true || availability > now || now - availability > context.maxAvailabilityAgeMs) return hold("AVAILABILITY_UNKNOWN");
    const expected = fingerprint(pick);
    if (context.latestFingerprint !== expected) return hold("CANDIDATE_CHANGED");
    if (!receipt) return hold("MISSING_RECEIPT");
    if (receipt.fingerprint !== expected) return hold("RECEIPT_MISMATCH");
    const key = context.reviewerKeys.get(receipt.keyId);
    if (!key || key.reviewerId !== receipt.reviewerId || key.reviewerId === atom(context.publisherId)
        || key.publicKey.asymmetricKeyType !== "ed25519") return hold("UNTRUSTED_REVIEWER");
    const fp = createHash("sha256").update(key.publicKey.export({ type: "spki", format: "der" })).digest("hex");
    for (const other of context.reviewerKeys.values()) {
      if (other.reviewerId !== key.reviewerId && createHash("sha256").update(other.publicKey.export({ type: "spki", format: "der" })).digest("hex") === fp) return hold("ALIASED_REVIEWER_KEY");
    }
    const reviewed = time(receipt.reviewedAt), expires = time(receipt.expiresAt);
    if (reviewed < Math.max(observed, availability) || reviewed > now || now >= expires
        || expires > start || expires - reviewed > context.maxReceiptAgeMs || now - reviewed > context.maxReceiptAgeMs) return hold("STALE_REVIEW");
    const bytes = receiptBytes(receipt);
    if (receipt.evidence.some(e => time(e.retrievedAt) > reviewed)) return hold("FUTURE_SOURCE");
    if (receipt.evidence.some(e => now - time(e.retrievedAt) > context.maxEvidenceAgeMs
      || (e.role === "MARKET" && time(e.retrievedAt) < observed)
      || (e.role === "AVAILABILITY" && time(e.retrievedAt) < availability))) return hold("STALE_SOURCE");
    if (typeof receipt.signature !== "string" || !/^[A-Za-z0-9+/]{86}==$/.test(receipt.signature)
        || !verify(null, bytes, key.publicKey, Buffer.from(receipt.signature, "base64"))) return hold("BAD_SIGNATURE");
    if (context.consumedReceiptIds.has(receipt.receiptId)) return hold("RECEIPT_CONSUMED");
    if (receipt.verdict !== "SUPPORT") return hold(receipt.verdict);
    return { allow: true, mode: "REVIEWED", receiptId: receipt.receiptId };
  } catch { return hold("MALFORMED_INPUT"); }
}
// Isolated fixture entry point only; deliberately cannot call an actual writer.
export function rehearse(picks: readonly { pick: Pick; receipt?: Receipt; context: Context }[]) {
  const seen = new Set<string>();
  return picks.map(({ pick, receipt, context }) => {
    const decision = assess(pick, receipt, context);
    if (decision.allow && decision.mode === "REVIEWED" && decision.receiptId) {
      if (seen.has(decision.receiptId)) return { allow: false, reason: "RECEIPT_CONSUMED" } as const;
      seen.add(decision.receiptId);
    }
    return decision;
  });
}

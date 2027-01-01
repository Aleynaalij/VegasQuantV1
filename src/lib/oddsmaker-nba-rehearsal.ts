import { createHash } from "node:crypto";
import { assess, fingerprint, receiptBytes, type Context, type Pick, type Receipt } from "./oddsmaker-receipt.ts";

// Mirrors the p jsonb argument consumed by private.publish_nba_research_leg.
// This is an isolated fixture adapter, not a production data loader.
export type NbaResearchPayload = {
  observation_id: string; player: string; market: string; book: string; odds: number; line: string;
  history: { date: string; value: number }[]; why: string; risk: string; sources: string[];
};
export type NbaFixtureSnapshot = {
  observationId: string; fixtureId: string; subjectId: string; athleteName: string;
  market: string; book: string; line: string; americanOdds: number; side: "Over";
  period: "full"; quoteObservedAt: string; startsAt: string;
  availabilityVerifiedAt: string; availabilityConfirmed: boolean;
};

// Hash the precise payload, including source/rationale/history. Stable ordered field array,
// explicit source order and explicit history order; unknown keys cannot silently enter the mock writer.
function payloadBytes(payload: NbaResearchPayload): string {
  const keys = ["observation_id", "player", "market", "book", "odds", "line", "history", "why", "risk", "sources"];
  if (Object.keys(payload).some(k => !keys.includes(k))
      || !Array.isArray(payload.history) || payload.history.length < 5
      || payload.history.some(h => Object.keys(h).sort().join(",") !== "date,value"
        || !/^\d{4}-\d{2}-\d{2}$/.test(h.date) || !Number.isFinite(h.value))
      || !Array.isArray(payload.sources) || payload.sources.some(s => typeof s !== "string")
      || typeof payload.why !== "string" || !payload.why.trim()
      || typeof payload.risk !== "string" || !payload.risk.trim()) throw Error("invalid fixture payload");
  return JSON.stringify(["nba-research-fixture/v1",
    payload.observation_id, payload.player, payload.market, payload.book, payload.odds, payload.line,
    payload.history.map(h => [h.date, h.value]), payload.why, payload.risk, payload.sources]);
}
export function mapNbaResearchFixture(payload: NbaResearchPayload, source: NbaFixtureSnapshot): Pick {
  if (payload.observation_id !== source.observationId || payload.player !== source.athleteName
      || payload.market !== source.market || payload.book !== source.book
      || payload.line !== source.line || payload.odds !== source.americanOdds
      || source.side !== "Over" || source.period !== "full") throw Error("fixture/quote mismatch");
  // The real reader must establish subjectId from an authoritative ID mapping, never a name-only guess.
  return { candidateId: createHash("sha256").update(payloadBytes(payload)).digest("hex"), sport: "nba", fixtureId: source.fixtureId,
    subjectId: source.subjectId, market: source.market, period: source.period, side: "over",
    line: source.line, book: source.book, americanOdds: source.americanOdds,
    quoteObservedAt: source.quoteObservedAt, startsAt: source.startsAt,
    availabilityVerifiedAt: source.availabilityVerifiedAt };
}
export type FixtureResult = { published: true; mockPublicationId: string; replay: boolean }
  | { published: false; reason: string };
type MockRow = Readonly<{
  mockPublicationId: string; businessKey: string; fingerprint: string; payload: string; payloadJson: string;
  signedReceiptBytes?: string; signature?: string; receiptId?: string;
}>;
// One original publication per subject / fixture / market / period / side / book.
// Line, price and freshness are candidate-version fields, not a new original.
// Changed originals require an explicitly designed corrections path; none is implemented.
function businessKey(pick: Pick): string {
  return createHash("sha256").update(JSON.stringify(["nba-research-original/v1",
    pick.sport, pick.fixtureId, pick.subjectId, pick.market, pick.period, pick.side, pick.book])).digest("hex");
}
/**
 * A deliberately synchronous disposable fixture store. It cannot make network requests:
 * no callback/client, no provider, no credentials, no real writer. Its in-memory row is the
 * mock publisher's receipt, committed with the consumed ID only after a successful mock call.
 * This demonstrates semantics, NOT cross-process/database atomicity.
 */
export class NbaOddsmakerRehearsal {
  private rows = new Map<string, MockRow>();
  private used = new Map<string, string>();
  public mockPublisherCalls = 0;
  public publish(input: {
    payload: NbaResearchPayload; source: NbaFixtureSnapshot;
    // A fresh independently fetched authoritative snapshot, not the candidate's original copy.
    latest: NbaFixtureSnapshot; receipt?: Receipt;
    context: Omit<Context, "latestFingerprint" | "availabilityConfirmed" | "consumedReceiptIds">;
    failMockWriter?: boolean;
  }): FixtureResult {
    try {
      const pick = mapNbaResearchFixture(input.payload, input.source);
      // Rebuild from latest independently-read identity. If the current quote differs, hold.
      let latest: Pick;
      try { latest = mapNbaResearchFixture(input.payload, input.latest); }
      catch { return { published:false, reason:"CANDIDATE_CHANGED" }; }
      const id = fingerprint(pick);
      if (fingerprint(latest) !== id) return { published:false, reason:"CANDIDATE_CHANGED" };
      const key = businessKey(pick), existing = this.rows.get(key);
      const receiptId = input.receipt?.receiptId, payload = payloadBytes(input.payload);
      const signedReceiptBytes = input.receipt && receiptBytes(input.receipt).toString("base64");
      const signature = input.receipt?.signature;
      // Verify the receipt, mode, freshness and identity on retries too; the private ledger
      // only removes the consumed bit for this exact existing receipt/fingerprint. A forged
      // retry, changed receipt, or expired receipt cannot become a fresh publication.
      const exactReplay = existing && existing.fingerprint === id && existing.payload === payload
        && existing.receiptId === receiptId && existing.signedReceiptBytes === signedReceiptBytes
        && existing.signature === signature;
      if (existing && receiptId && existing.receiptId === receiptId && !exactReplay)
        return { published:false, reason:"RECEIPT_REWRITE" };
      const consumed = new Set(this.used.keys());
      if (exactReplay && receiptId && this.used.get(receiptId) === id) consumed.delete(receiptId);
      const decision = assess(pick, input.receipt, { ...input.context,
        latestFingerprint:fingerprint(latest), availabilityConfirmed:input.latest.availabilityConfirmed,
        consumedReceiptIds:consumed });
      if (!decision.allow) return { published:false, reason:decision.reason };
      if (existing) {
        if (!exactReplay || (decision.mode === "REVIEWED" && existing.receiptId !== decision.receiptId))
          return { published:false, reason:"ALREADY_PUBLISHED" };
        return { published:true, mockPublicationId:existing.mockPublicationId, replay:true };
      }
      this.mockPublisherCalls++;
      if (input.failMockWriter) return { published:false, reason:"MOCK_WRITER_FAILED" };
      const row: MockRow = Object.freeze({ mockPublicationId:"mock-" + id, businessKey:key, fingerprint:id, payload,
        payloadJson:JSON.stringify(input.payload),
        receiptId:decision.mode === "REVIEWED" ? decision.receiptId : undefined,
        signedReceiptBytes:decision.mode === "REVIEWED" ? signedReceiptBytes : undefined,
        signature:decision.mode === "REVIEWED" ? signature : undefined });
      this.rows.set(key,row);
      if (row.receiptId) this.used.set(row.receiptId,id);
      return { published:true, mockPublicationId:row.mockPublicationId, replay:false };
    } catch { return { published:false, reason:"MALFORMED_OR_UNMATCHED_FIXTURE" }; }
  }
  public getMockRecord(mockPublicationId: string): MockRow | undefined {
    const row = [...this.rows.values()].find(r => r.mockPublicationId === mockPublicationId);
    return row && Object.freeze({...row}); // only immutable strings leave the fixture ledger
  }
  public counts() { return { published:this.rows.size, consumed:this.used.size, mockPublisherCalls:this.mockPublisherCalls }; }
}

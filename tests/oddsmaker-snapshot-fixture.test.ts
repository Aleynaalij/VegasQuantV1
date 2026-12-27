import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectSnapshotFixture, type SnapshotFixture } from "../scripts/oddsmaker/snapshot-fixture";
import { type Snapshot, type Row } from "../scripts/oddsmaker/snapshot-identity";

function fixture(): SnapshotFixture {
  const snapshot: Snapshot = {
    fixtureId: "synthetic-game", subjectId: "synthetic-player-id", playerName: "Synthetic Player",
    matchup: "Fixture A @ Fixture B", market: "receptions", marketLabel: "Full game · 3+ receptions",
    observationId: "synthetic-quote", observationFingerprint: "a".repeat(64), book: "FanDuel",
    americanOdds: -180, line: "3", providerLine: 2.5, side: "at_least", period: "full",
    quoteObservedAt: "2099-01-01T10:00:00Z", startsAt: "2099-01-01T12:00:00Z",
    availabilityVerifiedAt: "2099-01-01T10:01:00Z", availabilityConfirmed: true,
  };
  const row: Row = {market: snapshot.marketLabel, research: true, analysis_kind: "RESEARCH_BOARD",
    pick_of_day: false, fun_play: false, copy_text: "Synthetic Player 3+ receptions",
    quote: "FanDuel -180", matchup: snapshot.matchup, name: snapshot.playerName,
    game_id: snapshot.fixtureId, book: snapshot.book, odds: snapshot.americanOdds,
    quote_observed_at: snapshot.quoteObservedAt, research_evidence: {fixture: true}};
  return {fixtureOnly: true, version: "oddsmaker-snapshot-fixture/v1", now: "2099-01-01T10:02:00Z",
    release: {stage_id: "synthetic-stage", title: "Synthetic only", expires_at: "2099-01-01T11:00:00Z",
      publication_key: "synthetic-key", candidates: [row]}, snapshots: [{index: 0, snapshot}]};
}

test("snapshot-only inspection never accesses network or writer, even for complete inputs", () => {
  const original = globalThis.fetch;
  let network = 0, writer = 0;
  globalThis.fetch = () => { network++; throw Error("network forbidden"); };
  try {
    const input = Object.assign(fixture(), {publish: () => { writer++; throw Error("write forbidden"); }});
    const output = inspectSnapshotFixture(input);
    assert.equal(output.state, "HOLD");
    assert.equal(output.inventory[0].reason, "INDEPENDENT_REVIEW_REQUIRED");
    assert.equal(output.publishAttempts, 0);
    assert.equal(network, 0);
    assert.equal(writer, 0);
    assert.equal(JSON.stringify(output).includes("Synthetic Player"), false);
  } finally { globalThis.fetch = original; }
});

test("missing, duplicate, stale, future and unknown availability explicitly hold", () => {
  const reason = (mutate: (f: SnapshotFixture) => void) => {
    const f = fixture(); mutate(f); const result = inspectSnapshotFixture(f);
    assert.equal(result.state, "HOLD"); assert.equal(result.publishAttempts, 0); return result.inventory[0].reason;
  };
  assert.equal(reason(f => {f.snapshots = []}), "MISSING");
  assert.equal(reason(f => {f.snapshots.push(f.snapshots[0])}), "AMBIGUOUS");
  assert.equal(reason(f => {f.now = "2099-01-01T10:30:00Z"}), "STALE");
  assert.equal(reason(f => {f.now = "2099-01-01T09:59:00Z"}), "STALE");
  assert.equal(reason(f => {f.snapshots[0].snapshot.availabilityVerifiedAt = "2099-01-01T09:00:00Z"}), "STALE");
  assert.equal(reason(f => {f.snapshots[0].snapshot.availabilityConfirmed = false}), "AVAILABILITY_UNKNOWN");
  assert.equal(reason(f => {f.snapshots[0].snapshot.subjectId = ""}), "IDENTITY_MISMATCH");
  assert.equal(reason(f => {f.snapshots[0].snapshot.americanOdds = -190}), "IDENTITY_MISMATCH");
  assert.equal(reason(f => {f.snapshots[0].index = 2}), "INVALID_FIXTURE");
});

test("candidate identity preserves #569 reference digests", () => {
  const actual = inspectSnapshotFixture(fixture()).inventory[0];
  assert.equal(actual.candidateId, "61441876daf9199507f4a9b5d849f39d81e7112520de1d8305950f2651954b4d");
  assert.equal(actual.fingerprint, "2fc34a5714a83384dd599d3688bec25eef0a2aeba555addc651f9fbbb3cfa52f");
});

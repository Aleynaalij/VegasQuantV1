import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectSnapshotFixture, type SnapshotFixture } from "../scripts/oddsmaker/snapshot-fixture";
import { type Snapshot, type Row } from "../scripts/oddsmaker/snapshot-identity";

function fixture(market = "receptions", label = "receptions", threshold = 3): SnapshotFixture {
  const snapshot: Snapshot = {
    fixtureId: "synthetic-game", subjectId: "synthetic-player-id", playerName: "Synthetic Player",
    matchup: "Fixture A @ Fixture B", market, marketLabel: `Full game · ${threshold}+ ${label}`,
    observationId: "synthetic-quote", observationFingerprint: "a".repeat(64), book: "FanDuel",
    americanOdds: -180, line: String(threshold), providerLine: threshold - 0.5, side: "at_least", period: "full",
    quoteObservedAt: "2099-01-01T10:00:00Z", startsAt: "2099-01-01T12:00:00Z",
    availabilityVerifiedAt: "2099-01-01T10:01:00Z", availabilityConfirmed: true,
  };
  const row: Row = {market: snapshot.marketLabel, research: true, analysis_kind: "RESEARCH_BOARD",
    pick_of_day: false, fun_play: false, copy_text: `Synthetic Player ${threshold}+ ${label}`,
    quote: "FanDuel -180", matchup: snapshot.matchup, name: snapshot.playerName,
    game_id: snapshot.fixtureId, book: snapshot.book, odds: snapshot.americanOdds,
    quote_observed_at: snapshot.quoteObservedAt, research_evidence: {fixture: true}};
  return {fixtureOnly: true, version: "oddsmaker-snapshot-fixture/v1", now: "2099-01-01T10:02:00Z",
    release: {stage_id: "synthetic-stage", title: "Synthetic only", expires_at: "2099-01-01T11:00:00Z",
      publication_key: "synthetic-key", candidates: [row]}, snapshots: [{index: 0, snapshot, expected: {fixtureId: "synthetic-game", playerName: "Synthetic Player", subjectId: "synthetic-player-id", observationId: "synthetic-quote", observationFingerprint: "a".repeat(64)}}]};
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

test("empty release, malformed source and nonempty wrong identities cannot qualify", () => {
  const check = (mutate: (f: SnapshotFixture) => void, reason: string) => {
    const f=fixture(); mutate(f);
    const output=inspectSnapshotFixture(f);
    assert.equal(output.state,"HOLD"); assert.equal(output.publishAttempts,0);
    assert.equal(output.inventory[0].reason,reason);
    assert.equal(output.inventory[0].candidateId,null);
  };
  check(f => { f.release.candidates=[]; f.snapshots=[]; }, "INVALID_FIXTURE");
  check(f => { f.snapshots[0].index=-1; }, "INVALID_FIXTURE");
  check(f => { f.snapshots[0].snapshot=null as unknown as Snapshot; }, "IDENTITY_MISMATCH");
  check(f => { f.snapshots[0].snapshot.fixtureId="wrong-game"; }, "IDENTITY_MISMATCH");
  check(f => { f.snapshots[0].snapshot.subjectId="wrong-player-id"; }, "IDENTITY_MISMATCH");
  check(f => { f.snapshots[0].snapshot.playerName="Wrong Player"; }, "IDENTITY_MISMATCH");
  check(f => { f.snapshots[0].snapshot.observationId="wrong-quote"; }, "IDENTITY_MISMATCH");
  check(f => { f.snapshots[0].snapshot.observationFingerprint="b".repeat(64); }, "IDENTITY_MISMATCH");
  check(f => { f.snapshots[0].snapshot.observationFingerprint="malformed"; }, "IDENTITY_MISMATCH");
  check(f => { f.snapshots[0].snapshot.providerLine=99.5; }, "IDENTITY_MISMATCH");
});
test("expiry equality, kickoff and freshness boundaries are fail closed", () => {
  const check = (mutate: (f: SnapshotFixture) => void, reason: string) => {
    const f=fixture(); mutate(f);
    const output=inspectSnapshotFixture(f);
    assert.equal(output.state,"HOLD"); assert.equal(output.publishAttempts,0);
    assert.equal(output.inventory[0].reason,reason);
  };
  check(f => { f.release.expires_at=f.now; }, "STALE");
  check(f => { f.snapshots[0].snapshot.startsAt=f.now; }, "STALE");
  check(f => { f.now="2099-01-01T10:15:00Z"; f.snapshots[0].snapshot.availabilityVerifiedAt="2099-01-01T10:10:00Z"; }, "INDEPENDENT_REVIEW_REQUIRED");
  check(f => { f.now="2099-01-01T10:15:00.001Z"; f.snapshots[0].snapshot.availabilityVerifiedAt="2099-01-01T10:15:00Z"; }, "STALE");
  check(f => { f.now="2099-01-01T10:06:00.001Z"; }, "STALE");
});
test("all supported research market families preserve #569 exact identity and fingerprint", () => {
  const golden = [
    ["receptions","receptions",3,"61441876daf9199507f4a9b5d849f39d81e7112520de1d8305950f2651954b4d","2fc34a5714a83384dd599d3688bec25eef0a2aeba555addc651f9fbbb3cfa52f"],
    ["rushing_yards","rushing yards",50,"6c88b3124a3a1941783939d86f2c63b35f9c898ec0cf55ad8b9ca5386db96e7b","85ff589e3f296d1a138d98d66d51c9959076b8c14ea2536296bd8ec16977c92d"],
    ["receiving_yards","receiving yards",40,"c4000ae8152e9732ac99b0bfe12bd985aa2622aaae1df345e5e132890df9685c","898cf4e10f3caa836dfa55d792d8791fca20e6454ac02edee5c6331db1d9d700"],
    ["passing_yards","passing yards",200,"de070ef602a677783eb743dcd8c62065ff54d58f24e08a24e6c72820159763f3","39b08c05b256b2192fabc5270630e711da4236160d734bc6e84446dbd4e680bd"],
  ] as const;
  for (const [market,label,threshold,id,hash] of golden) {
    const output=inspectSnapshotFixture(fixture(market,label,threshold));
    assert.equal(output.inventory[0].candidateId,id,market);
    assert.equal(output.inventory[0].fingerprint,hash,market);
    assert.equal(output.inventory[0].reason,"INDEPENDENT_REVIEW_REQUIRED");
    assert.equal(output.publishAttempts,0);
  }
});

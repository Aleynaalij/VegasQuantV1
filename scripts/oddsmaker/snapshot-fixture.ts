import { fingerprint, researchPick, type CandidateRelease, type Snapshot } from "./snapshot-identity";

// Separate synthetic expectation, not an independently authenticated crosswalk.
type Binding = Pick<Snapshot, "fixtureId" | "playerName" | "subjectId" | "observationId" | "observationFingerprint">;
type Entry = { index: number; snapshot: Snapshot; expected: Binding };
export type SnapshotFixture = {
  fixtureOnly: true;
  version: "oddsmaker-snapshot-fixture/v1";
  now: string;
  release: CandidateRelease;
  snapshots: Entry[];
};
type Reason = "MISSING" | "AMBIGUOUS" | "IDENTITY_MISMATCH" | "STALE" | "AVAILABILITY_UNKNOWN" | "INDEPENDENT_REVIEW_REQUIRED" | "INVALID_FIXTURE";
type Result = { index: number; outcome: "HOLD"; reason: Reason; candidateId: string | null; fingerprint: string | null };
const held = (index: number, reason: Reason, candidateId: string | null = null, version: string | null = null): Result =>
  ({ index, outcome: "HOLD", reason, candidateId, fingerprint: version });
const fresh = (timestamp: string, now: number, ttl: number) => {
  const t = Date.parse(timestamp);
  return Number.isFinite(t) && t <= now && now - t <= ttl;
};

/** Offline fixture inventory only. There is intentionally no SUPPORT result or writer. */
export function inspectSnapshotFixture(input: SnapshotFixture) {
  const result = (inventory: Result[]) => ({ fixtureOnly: true as const, state: "HOLD" as const, inventory, publishAttempts: 0 as const });
  try {
    const { release, snapshots } = input;
    const now = Date.parse(input.now);
    if (input.fixtureOnly !== true || input.version !== "oddsmaker-snapshot-fixture/v1" ||
      !Number.isFinite(now) || !Array.isArray(release.candidates) || release.candidates.length === 0 || !Array.isArray(snapshots) ||
      !release.stage_id || !release.title.trim() || !release.publication_key ||
      snapshots.some(e => !e || typeof e !== "object" || !Number.isInteger(e.index) || e.index < 0 || e.index >= release.candidates.length))
      return result([held(-1, "INVALID_FIXTURE")]);
    return result(release.candidates.map((row, index) => {
      const entries = snapshots.filter(e => e.index === index);
      if (!entries.length) return held(index, "MISSING");
      if (entries.length !== 1) return held(index, "AMBIGUOUS");
      const {snapshot: s, expected} = entries[0];
      try {
        if (!s || !expected || typeof s !== "object" || typeof expected !== "object" ||
          !["fixtureId", "playerName", "subjectId", "observationId", "observationFingerprint"].every(key => {
            const k = key as keyof Binding;
            const value = expected[k];
            return typeof value === "string" && value.length > 0 && value.trim() === value && s[k] === value;
          }) || !/^[a-f0-9]{64}$/.test(expected.observationFingerprint))
          return held(index, "IDENTITY_MISMATCH");
        const pick = researchPick(release, row, s);
        const version = fingerprint(pick);
        const hold = (reason: Reason) => held(index, reason, pick.candidateId, version);
        if (!(Date.parse(release.expires_at) > now) || !(Date.parse(s.startsAt) > now) ||
          !fresh(s.quoteObservedAt, now, 15 * 60_000) || !fresh(s.availabilityVerifiedAt, now, 5 * 60_000))
          return hold("STALE");
        if (s.availabilityConfirmed !== true) return hold("AVAILABILITY_UNKNOWN");
        // Even exact, fresh fixture input does not prove independent evidence or authorization.
        return hold("INDEPENDENT_REVIEW_REQUIRED");
      } catch { return held(index, "IDENTITY_MISMATCH"); }
    }));
  } catch { return result([held(-1, "INVALID_FIXTURE")]); }
}

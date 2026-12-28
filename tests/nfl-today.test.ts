import assert from "node:assert/strict";
import test from "node:test";
import {
  assessNflToday,
  nflTodaySnapshot,
  nflTodayTarget,
  nflTodayIdentity,
  type TodayIdentity,
} from "../src/lib/nfl-today.ts";
const now = Date.parse("2026-12-27T17:00:00Z");
const key: TodayIdentity = {
  legKey: "candidate:11111111-1111-4111-8111-111111111111:1",
  releaseId: "11111111-1111-4111-8111-111111111111",
  legIndex: 1,
  gameId: "22222222-2222-4222-8222-222222222222",
  player: "Fixture Player",
  market: "Full game · 5+ receptions",
  book: "FanDuel",
  odds: -200,
  quoteObservedAt: "2026-12-27T16:50:00Z",
};
const context = () => ({
  version: "nfl-today-context-v1",
  gateAccepted: true,
  withdrawn: false,
  identity: { ...key },
  publishedAt: "2026-12-27T16:55:00Z",
  kickoff: "2026-12-27T18:00:00Z",
  expiresAt: "2026-12-27T18:00:00Z",
  quoteMatchCount: 1,
  quoteReceipt: {
    id: "33333333-3333-4333-8333-333333333333",
    fingerprint: "a".repeat(64),
    isLatest: true,
    matchesCurrentPrice: true,
    observedAt: key.quoteObservedAt,
    recordedAt: "2026-12-27T16:51:00Z",
    sourceRecorded: true,
  },
  scouting: {
    hold: false,
    risky: false,
    availability: null,
    matchup: { rank: 30, of: 32, games: 14, allowed: 78 },
    volume: 6.2,
    comparableSample: 5,
  },
});
test("complete legacy scouting is still unverified without dated and bound evidence", () => {
  const c = context();
  Object.assign(c.scouting, { evidenceCount: 4, availabilityFresh: true });
  const x = assessNflToday(key, c, now);
  assert.equal(x.status, "UNVERIFIED");
  assert.equal(x.publishedAt, c.publishedAt);
  assert.equal(x.quoteAsOf, key.quoteObservedAt);
  assert.equal(x.evidence.length, 3);
  assert(x.gaps.some((x) => x.includes("dates")));
  assert(x.gaps.some((x) => x.includes("availability")));
  assert(!("probability" in x));
  assert(!("canCopy" in x));
});
test("L5 is never read, changed or used as a current assessment", () => {
  const c = context(),
    l5 = { cleared: 5, sample: 5 };
  Object.assign(c, { l5, confidence: 100, approved: true });
  const before = JSON.stringify(c);
  assert.equal(assessNflToday(key, c, now).status, "UNVERIFIED");
  assert.equal(JSON.stringify(c), before);
  c.scouting.matchup.rank = 1;
  assert.equal(assessNflToday(key, c, now).status, "UNVERIFIED");
  assert.deepEqual(l5, { cleared: 5, sample: 5 });
});
test("full identity is checked independently for every field; no player dedup", () => {
  const changes: Record<keyof TodayIdentity, unknown> = {
    legKey: key.legKey.replace(":1", ":2"),
    releaseId: "44444444-4444-4444-8444-444444444444",
    legIndex: 2,
    gameId: "44444444-4444-4444-8444-444444444444",
    player: "Other Player",
    market: "Full game · 40+ receiving yards",
    book: "DraftKings",
    odds: -220,
    quoteObservedAt: "2026-12-27T16:49:00Z",
  };
  for (const [field, value] of Object.entries(changes)) {
    const c = context();
    Object.assign(c.identity, { [field]: value });
    const x = assessNflToday(key, c, now);
    assert.equal(x.status, "UNVERIFIED", field);
    assert.match(x.reason, /exact published selection/, field);
    assert.deepEqual(x.evidence, []);
  }
});
test("unsupported period, side, thresholds and malformed identities fail closed", () => {
  for (const market of [
    "Q1 · 5+ receptions",
    "Full game · Under 4.5 receptions",
    "Full game · 0+ receptions",
    "Full game · Over 4.5 receptions",
  ]) {
    assert.equal(nflTodayTarget(market), null);
    assert.match(
      assessNflToday({ ...key, market }, context(), now).reason,
      /unsupported/,
    );
  }
  assert.equal(nflTodayTarget(key.market)?.line, 4.5);
  assert.match(
    assessNflToday({ ...key, legIndex: 0 }, context(), now).reason,
    /invalid/,
  );
});
test("unverified, missing, withdrawn or expired rows cannot retain prior labels", () => {
  for (const edit of [
    { gateAccepted: false },
    { withdrawn: undefined },
    { withdrawn: null },
    { withdrawn: true },
    { expiresAt: new Date(now).toISOString() },
    { publishedAt: new Date(now + 1).toISOString() },
  ]) {
    assert.equal(
      assessNflToday(key, { ...context(), ...edit }, now).status,
      "UNVERIFIED",
    );
  }
  const c = context();
  c.scouting.hold = true;
  assert.equal(
    nflTodaySnapshot([key], [c], now).get(key.legKey)?.status,
    "CAUTION",
  );
  for (const response of [null, [], { error: "denied" }, [c, c]]) {
    const x = nflTodaySnapshot([key], response, now).get(key.legKey)!;
    assert.equal(x.status, "UNVERIFIED");
    assert.deepEqual(x.evidence, []);
  }
});
test("current warning is caution with incomplete verification, never clearance", () => {
  for (const availability of [
    "OUT",
    "Doubtful",
    "Questionable",
    "IR",
    "Inactive",
    "PUP",
  ]) {
    const c = context();
    c.scouting.availability = availability as any;
    const x = assessNflToday(key, c, now);
    assert.equal(x.status, "CAUTION", availability);
    assert.match(x.reason, /verification is incomplete/);
  }
  const c = context();
  c.scouting.risky = true;
  assert.equal(assessNflToday(key, c, now).status, "CAUTION");
  // A stale quote takes priority over published warning flags.
  c.quoteReceipt.observedAt = "2026-12-20T16:50:00Z";
  assert.equal(assessNflToday(key, c, now).status, "UNVERIFIED");
});
test("receipt identity, unexpected legacy URLs, ambiguity and chronology are fail closed", () => {
  const bad = [
    { quoteMatchCount: 0 },
    { quoteMatchCount: 2 },
    ...[
      { fingerprint: "not-a-hash" },
      { isLatest: false },
      { matchesCurrentPrice: false },
      { sourceRecorded: false },
      { sourceRecorded: undefined },
      { recordedAt: "2026-12-27T16:49:00Z" },
      { sourceUrl: "http://example.test" },
      { sourceUrl: "https://127.0.0.1/private" },
      { sourceUrl: "https://www.nfl.com/quote?api_key=secret" },
      { sourceUrl: "https://user:secret@example.test" },
      { sourceUrl: "https://github.com/private-repo/SYNTHETIC_SECRET" },
      { observedAt: "2026-12-27" },
      { observedAt: "2026-12-27T17:01:00Z" },
      { recordedAt: "2026-12-27T16:56:00Z" },
      { recordedAt: "2026-12-20T16:51:00Z" },
    ].map((edit) => ({ quoteReceipt: { ...context().quoteReceipt, ...edit } })),
  ];
  for (const edit of bad)
    assert.equal(
      assessNflToday(key, { ...context(), ...edit }, now).evidence.length,
      0,
    );
  const c = context();
  c.quoteReceipt.observedAt = "2026-12-27T11:50:00-05:00";
  assert.equal(assessNflToday(key, c, now).evidence.length, 3);
});
test("missing/thin/malformed metrics are omitted, not rendered as zero or favorable", () => {
  for (const matchup of [
    { rank: 0, of: 32, games: 14, allowed: 78 },
    { rank: 33, of: 32, games: 14, allowed: 78 },
    { rank: 1, of: 32, games: 2, allowed: 78 },
    null,
  ]) {
    const c = context();
    c.scouting.matchup = matchup as any;
    assert(
      !assessNflToday(key, c, now).evidence.some((e) => e.id === "opponent"),
    );
  }
  const c = context();
  c.scouting.comparableSample = 2;
  c.scouting.volume = NaN;
  const x = assessNflToday(key, c, now);
  assert(x.gaps.some((g) => g.includes("thinner")));
  assert(!x.evidence.some((e) => e.id === "opportunity"));
});
test("distinct thresholds/markets and stale refresh remain isolated", () => {
  const other = {
    ...key,
    legKey: key.legKey.replace(/:1$/, ":2"),
    legIndex: 2,
    market: "Full game · 40+ receiving yards",
  };
  const c = context();
  c.scouting.hold = true;
  const response = [c, { ...context(), identity: other }];
  const x = nflTodaySnapshot([key, other], response, now);
  assert.equal(x.get(key.legKey)?.status, "CAUTION");
  assert.equal(x.get(other.legKey)?.status, "UNVERIFIED");
  assert.equal(
    nflTodaySnapshot([key, other], [response[1]], now).get(key.legKey)?.status,
    "UNVERIFIED",
  );
});

// Runs the draft SQL in disposable local PGlite only. No hosted DB/client credentials.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
test("draft member projection enforces denial and exact-key isolation locally", () => {
  const r = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("./sql/nfl-today.mjs", import.meta.url))],
    { encoding: "utf8", timeout: 60000 },
  );
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test("expected identity comes from displayed row, not scouting or player name", () => {
  const row = {
    leg_key: key.legKey,
    release_id: key.releaseId,
    leg_index: 1,
    game_id: key.gameId,
    name: key.player,
    market: key.market,
    quote: "FanDuel -200",
    odds: -200,
    quote_observed_at: key.quoteObservedAt,
  };
  assert.deepEqual(nflTodayIdentity(row), key);
  assert.equal(nflTodayIdentity({ ...row, odds: -210 }), null);
  assert.equal(nflTodayIdentity({ ...row, release_id: null }), null);
  assert.equal(
    nflTodayIdentity({ ...row, market: "Q1 · 5+ receptions" }),
    null,
  );
});

test("member assessment cannot echo source links or arbitrary availability text", () => {
  const c = context();
  Object.assign(c.scouting, {
    injurySource: "https://raw.githubusercontent.com/private/SYNTHETIC_SECRET",
    availability: "Inactive",
  });
  const a = assessNflToday(key, c, now);
  assert.equal(a.status, "CAUTION");
  assert(a.evidence.every((e) => e.sourceUrl === null));
  assert.doesNotMatch(JSON.stringify(a), /https:|SYNTHETIC_SECRET/);
  Object.assign(c.scouting, { availability: "OUT https://example.test/SYNTHETIC_SECRET" });
  const invalid = assessNflToday(key, c, now);
  assert.equal(invalid.status, "UNVERIFIED");
  assert(!invalid.evidence.some((e) => e.id === "availability"));
  assert.doesNotMatch(JSON.stringify(invalid), /https:|SYNTHETIC_SECRET/);
});

test("team report completeness and missing athlete are not current active status", () => {
  for (const availability of [null, "ACTIVE", "AVAILABLE", "HEALTHY"]) {
    const c = context();
    Object.assign(c.scouting, {
      availability, availabilityFresh: true, coverageComplete: true,
      evidenceCount: 4, teamReport: { complete: true, athletes: [] },
    });
    const a = assessNflToday(key, c, now);
    assert.equal(a.status, "UNVERIFIED");
    assert(a.gaps.some((g) => g.includes("absence from a report is not clearance")));
  }
});

test("offline coverage audit counts gaps without treating report presence as athlete confirmation", () => {
  const r = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("./sql/nfl-today-evidence-audit.mjs", import.meta.url))],
    { encoding: "utf8", timeout: 60000 },
  );
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test("source-bound matchup detail is useful without promoting stale quote or absent availability", () => {
  const c = context();
  const source = {
    version: "source-matchup-v1", recordedAt: "2026-12-27T16:57:00Z",
    expiresAt: "2026-12-27T17:57:00Z", rank: 3, of: 32, games: 14, allowed: 68.643,
    recentDates: ["2026-12-21", "2026-12-14", "2026-12-07", "2026-11-30", "2026-11-23"].map(d => d+"T18:00:00Z"),
    recentValues: [45,34,124,59,51], recentOpportunities: [11,14,17,13,16],
    comparableDates: ["2026-12-14T18:00:00Z","2026-11-23T18:00:00Z","2026-10-20T18:00:00Z"],
    comparableValues: [45,34,124], comparableOpportunities: [11,14,17],
    availability: "NO_DESIGNATION", availabilityObservedAt: "2026-12-26T21:00:00Z",
  };
  Object.assign(c, { verifiedMatchup: source });
  const a = assessNflToday(key, c, now);
  assert.equal(a.status, "UNVERIFIED");
  assert(a.evidence.some(x => x.value.includes("Rank 3/32")));
  assert(a.evidence.some(x => x.value.includes("2026-12-14")));
  assert(a.evidence.some(x => x.value.includes("not confirmed active")));
  Object.assign(c.quoteReceipt, { matchesCurrentPrice: false });
  const stale = assessNflToday(key, c, now);
  assert.equal(stale.status, "UNVERIFIED");
  assert(stale.evidence.some(x => x.value.includes("Rank 3/32")));
  assert.equal(stale.quoteAsOf, null);
  Object.assign(c.quoteReceipt, { matchesCurrentPrice: true });
  source.rank = 30;
  assert.equal(assessNflToday(key, c, now).status, "UNVERIFIED");
  Object.assign(source, { availability: "OUT" });
  assert.equal(assessNflToday(key, c, now).status, "CAUTION");
  Object.assign(source, { expiresAt: "2026-12-27T16:59:00Z" });
  assert(!assessNflToday(key, c, now).evidence.some(x => x.label.startsWith("Source-bound")));
});

test("offline producer rejects incomplete, duplicate, wrong-team and stale source data", async () => {
  const { spawnSync } = await import("node:child_process");
  const run = spawnSync("python3", ["tests/nfl-today-evidence-test.py"], { encoding: "utf8" });
  assert.equal(run.error, undefined);
  assert.equal(run.status, 0, run.stderr || run.stdout);
});

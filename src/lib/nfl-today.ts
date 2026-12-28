import { verifiedNflMatchup } from "./nfl-today-matchup";
/**
 * Read-only interpretation of the v1 member projection. L5 and action eligibility are
 * deliberately absent. This version cannot emit favorable/neutral: the current producer
 * does not retain dated comparables or independently bound availability/subject evidence.
 */
export type TodayStatus = "FAVORABLE" | "NEUTRAL" | "CAUTION" | "UNVERIFIED";
export type TodayIdentity = {
  legKey: string;
  releaseId: string;
  legIndex: number;
  gameId: string;
  player: string;
  market: string;
  book: string;
  odds: number;
  quoteObservedAt: string;
};
export type TodayEvidence = {
  id: string;
  label: string;
  value: string;
  /** A publication timestamp is not the source's observation time. */
  observedAt: string | null;
  sourceUrl: string | null;
};
export type TodayAssessment = {
  status: TodayStatus;
  reason: string;
  assessedAt: string | null;
  publishedAt: string | null;
  quoteAsOf: string | null;
  evidence: TodayEvidence[];
  gaps: string[];
  /** The UI must not treat this as permission to copy/add/tail or Oddsmaker approval. */
  label: "Published matchup context · verification incomplete";
};
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {};
const txt = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim() : null;
const num = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const time = (v: unknown) => {
  const s = txt(v);
  return s && /(?:Z|[+-]\d{2}:\d{2})$/.test(s) && Number.isFinite(Date.parse(s))
    ? s
    : null;
};
// No source URL is a member field. Even a public-looking host/path can carry secrets.
const AVAILABILITY = new Set([
  "Q", "O", "D", "IR", "PUP", "OUT", "DOUBTFUL", "QUESTIONABLE",
  "INACTIVE", "INJURED RESERVE", "SUSPENDED", "PHYSICALLY UNABLE TO PERFORM",
  "ACTIVE", "AVAILABLE", "HEALTHY", "PROBABLE",
]);
const ADVERSE = new Set([
  "Q", "O", "D", "IR", "PUP", "OUT", "DOUBTFUL", "QUESTIONABLE",
  "INACTIVE", "INJURED RESERVE", "SUSPENDED", "PHYSICALLY UNABLE TO PERFORM",
]);
const publishedAvailability = (v: unknown) => {
  if (typeof v !== "string" || v.length > 80) return null;
  const status = v.trim().toUpperCase();
  return AVAILABILITY.has(status) ? status : null;
};
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export function nflTodayTarget(market: string) {
  const m =
    /^Full game · ([1-9][0-9]{0,2})\+ (rushing yards|receiving yards|passing yards|receptions)$/.exec(
      market,
    );
  return m
    ? {
        period: "full_game" as const,
        side: "Over" as const,
        threshold: Number(m[1]),
        line: Number(m[1]) - 0.5,
        providerMarket: {
          "rushing yards": "player_rush_yds",
          "receiving yards": "player_reception_yds",
          "passing yards": "player_pass_yds",
          receptions: "player_receptions",
        }[m[2]]!,
      }
    : null;
}

/**
 * Input is untrusted JSON from member_nfl_today_context_v1, not an arbitrary candidate.
 * Exact full leg identity must agree with the caller's displayed published row.
 * Unknown fields and raw prose are never used to derive a positive label.
 * The 8-hour bound is the existing research-board quote gate, NOT #584's fixture TTL.
 */
export function assessNflToday(
  expected: TodayIdentity,
  input: unknown,
  now: number,
): TodayAssessment {
  const r = obj(input),
    identity = obj(r.identity),
    scout = obj(r.scouting);
  const result: TodayAssessment = {
    status: "UNVERIFIED",
    reason: "Current matchup evidence is incomplete.",
    assessedAt: Number.isFinite(new Date(now).getTime())
      ? new Date(now).toISOString()
      : null,
    publishedAt: null,
    quoteAsOf: null,
    evidence: [],
    gaps: [],
    label: "Published matchup context · verification incomplete",
  };
  const fail = (reason: string) => {
    result.reason = reason;
    result.gaps.push(reason);
    return result;
  };
  if (!Number.isFinite(new Date(now).getTime()))
    return fail("Assessment time is invalid.");
  if (
    !uuid.test(expected.releaseId) ||
    !uuid.test(expected.gameId) ||
    !Number.isInteger(expected.legIndex) ||
    expected.legIndex < 1 ||
    expected.legKey !==
      `candidate:${expected.releaseId}:${expected.legIndex}` ||
    !nflTodayTarget(expected.market) ||
    !expected.player.trim() ||
    !expected.book.trim() ||
    !Number.isInteger(expected.odds) ||
    Math.abs(expected.odds) < 100 ||
    !time(expected.quoteObservedAt)
  ) {
    return fail("Selection identity is unsupported or invalid.");
  }
  for (const key of Object.keys(expected) as (keyof TodayIdentity)[]) {
    if (identity[key] !== expected[key])
      return fail("Evidence does not match this exact published selection.");
  }
  if (r.version !== "nfl-today-context-v1" || r.gateAccepted !== true)
    return fail("Gate-accepted research evidence is unavailable.");
  if (r.withdrawn !== false)
    return fail(
      r.withdrawn === true
        ? "This exact research selection was withdrawn."
        : "Withdrawal status is unverified.",
    );
  const kickoff = time(r.kickoff),
    expires = time(r.expiresAt),
    published = time(r.publishedAt);
  if (
    !kickoff ||
    !expires ||
    !published ||
    Date.parse(published) > now ||
    Date.parse(published) >= Date.parse(expires) ||
    Date.parse(expires) > Date.parse(kickoff) ||
    Date.parse(expires) <= now ||
    Date.parse(kickoff) <= now
  )
    return fail(
      "Pregame research has expired or its dates cannot be verified.",
    );
  result.publishedAt = published;
  const verified = verifiedNflMatchup(r.verifiedMatchup, now, Date.parse(kickoff));
  if (verified) {
    result.evidence.push({
      id: "opponent", label: "Source-bound historical opponent allowance (collected)",
      value: `Rank ${verified.rank}/32 (1 = least allowed); ${verified.allowed} per game over ${verified.games} prior games.`,
      observedAt: verified.recordedAt, sourceUrl: null,
    }, {
      id: "comparables", label: "Dated same-tier historical matchups (collected)",
      value: `${verified.comparable.dates.length} comparable appearances` +
        (verified.comparable.dates.length ? ": " + verified.comparable.dates.map((d, i) =>
          `${d.slice(0, 10)}: ${verified.comparable.values[i]} (${verified.comparable.opportunities[i]} opportunities)`).join("; ") : ""),
      observedAt: verified.recordedAt, sourceUrl: null,
    }, {
      id: "opportunity", label: "Recent recorded opportunities (collected)",
      value: verified.recent.dates.map((d, i) => `${d.slice(0, 10)}: ${verified.recent.opportunities[i]}`).join("; "),
      observedAt: verified.recordedAt, sourceUrl: null,
    });
    if (verified.availability !== "UNKNOWN") result.evidence.push({
      id: "availability", label: "Official report",
      value: verified.availability === "NO_DESIGNATION" ? "Full practice; no game designation (not confirmed active)" : verified.availability,
      observedAt: verified.availabilityObservedAt, sourceUrl: null,
    });
    result.gaps.push("Game-day activation, current role and material conditions require complete independently reviewed receipts.");
    if (verified.comparable.dates.length < 3) result.gaps.push("Comparable sample is thinner than three games.");
  }
  const receipt = obj(r.quoteReceipt);
  const observed = time(receipt.observedAt),
    recorded = time(receipt.recordedAt);
  if (
    r.quoteMatchCount !== 1 ||
    receipt.isLatest !== true ||
    receipt.matchesCurrentPrice !== true ||
    !uuid.test(String(receipt.id)) ||
    !/^[a-f0-9]{64}$/.test(String(receipt.fingerprint)) ||
    // Source location stays private; this marker is only a bounded recorded locator,
    // NOT public-resource validation or source-byte authentication.
    receipt.sourceRecorded !== true ||
    receipt.sourceUrl != null ||
    !observed ||
    !recorded ||
    Date.parse(observed) !== Date.parse(expected.quoteObservedAt) ||
    Date.parse(observed) > now ||
    Date.parse(recorded) > now ||
    Date.parse(recorded) < Date.parse(observed) ||
    now - Date.parse(observed) > 8 * 3600000 ||
    now - Date.parse(recorded) > 8 * 3600000 ||
    Date.parse(observed) > Date.parse(published) ||
    Date.parse(recorded) > Date.parse(published)
  )
    return fail(
      "The exact published book, line and price receipt is missing, ambiguous or expired.",
    );
  result.evidence.push({
    id: "quote",
    label: "Published book / line / price",
    value: `${expected.book} · ${expected.market} · ${expected.odds > 0 ? "+" : ""}${expected.odds}`,
    observedAt: observed,
    sourceUrl: null,
  });
  // As-of belongs only to the verified quote receipt, never to the whole assessment.
  result.quoteAsOf = observed;
  if (verified) {
    result.reason = verified.reason;
    if (verified.caution || scout.hold === true || scout.risky === true || ADVERSE.has(publishedAvailability(scout.availability) || "")) {
      result.status = "CAUTION";
      if (!verified.caution) result.reason = "Published research contains an adverse-context warning; current verification is incomplete.";
    }
    return result;
  }
  const matchup = obj(scout.matchup),
    rank = num(matchup.rank),
    of = num(matchup.of),
    games = num(matchup.games),
    allowed = num(matchup.allowed);
  if (
    rank !== null &&
    of !== null &&
    games !== null &&
    allowed !== null &&
    Number.isInteger(rank) &&
    Number.isInteger(of) &&
    Number.isInteger(games) &&
    rank >= 1 &&
    rank <= of &&
    of <= 32 &&
    of >= 24 &&
    games >= 3 &&
    allowed >= 0
  ) {
    result.evidence.push({
      id: "opponent",
      label: "Published opponent allowance",
      value: `Rank ${rank}/${of} (1 = least allowed); ${allowed} per game over ${games} games. Historical, not a forecast.`,
      observedAt: null,
      sourceUrl: null,
    });
  } else result.gaps.push("Opponent allowance sample is missing or invalid.");
  const volume = num(scout.volume);
  if (volume !== null && volume >= 0)
    result.evidence.push({
      id: "opportunity",
      label: "Published recent opportunity",
      value: `${volume} per appearance over five recorded appearances; current role unverified.`,
      observedAt: null,
      sourceUrl: null,
    });
  else result.gaps.push("Recent opportunity sample is incomplete.");
  const comparable = num(scout.comparableSample);
  result.gaps.push(
    comparable === null || !Number.isInteger(comparable) || comparable < 3
      ? "Comparable-opponent sample is missing or thinner than three games."
      : "Comparable-opponent game dates and source receipts are not retained.",
  );
  const availability = publishedAvailability(scout.availability);
  if (availability)
    result.evidence.push({
      id: "availability",
      label: "Published availability report",
      value: availability + " · current status unverified",
      observedAt: null,
      sourceUrl: null,
    });
  // availabilityFresh/evidenceCount are producer summaries, not independently dated receipts.
  result.gaps.push(
    "No independently bound, timestamped official availability confirmation; absence from a report is not clearance.",
  );
  result.gaps.push(
    "Current team/subject and exact opponent binding are not independently retained.",
  );
  result.gaps.push(
    "Dated role, script/rest and kickoff-weather evidence is incomplete.",
  );
  if (
    scout.hold === true ||
    scout.risky === true ||
    (availability !== null && ADVERSE.has(availability))
  ) {
    result.status = "CAUTION";
    result.reason =
      "Published research contains an adverse-context warning; current verification is incomplete.";
  }
  return result;
}

/** Replace, never merge, a response. Missing/error/revoked rows cannot retain an old TODAY badge. */
export function nflTodaySnapshot(
  expected: readonly TodayIdentity[],
  response: unknown,
  now: number,
) {
  const grouped = new Map<string, unknown[]>();
  for (const row of Array.isArray(response) ? response : []) {
    const key = txt(obj(obj(row).identity).legKey);
    if (key) grouped.set(key, [...(grouped.get(key) || []), row]);
  }
  return new Map(
    expected.map((e) => {
      const candidates = grouped.get(e.legKey) || [];
      return [
        e.legKey,
        assessNflToday(e, candidates.length === 1 ? candidates[0] : null, now),
      ] as const;
    }),
  );
}

/** Build expected identity from the already displayed row, never from the scouting response. */
export function nflTodayIdentity(row: {
  leg_key: string;
  release_id: string | null;
  leg_index: number | null;
  game_id: string;
  name: string;
  market: string;
  quote: string | null;
  odds: number | null;
  quote_observed_at: string | null;
}): TodayIdentity | null {
  const price = row.quote && /^(.+) ([+-]?[0-9]{3,5})$/.exec(row.quote);
  if (
    !price ||
    typeof row.odds !== "number" ||
    Number(price[2]) !== row.odds ||
    !row.release_id ||
    !row.leg_index ||
    !row.quote_observed_at
  )
    return null;
  const expected: TodayIdentity = {
    legKey: row.leg_key,
    releaseId: row.release_id,
    legIndex: row.leg_index,
    gameId: row.game_id,
    player: row.name,
    market: row.market,
    book: price[1],
    odds: row.odds,
    quoteObservedAt: row.quote_observed_at,
  };
  if (
    !uuid.test(expected.releaseId) ||
    !uuid.test(expected.gameId) ||
    expected.legKey !==
      `candidate:${expected.releaseId}:${expected.legIndex}` ||
    !nflTodayTarget(expected.market) ||
    !time(expected.quoteObservedAt) ||
    !Number.isInteger(expected.legIndex) ||
    expected.legIndex < 1
  )
    return null;
  return expected;
}

"use client";
// TODAY beside L5 (Elo, Dec 27; contract docs/product/nfl-today-context.md). L5 is historical
// form; TODAY is published matchup context with its verification state. Neither is an Oddsmaker
// verdict or permission to copy, add, save or tail: those stay with the existing hold rules.
import {
  nflTodayIdentity,
  nflTodaySnapshot,
  type TodayAssessment,
  type TodayIdentity,
  type TodayStatus,
} from "@/lib/nfl-today";

/**
 * The member read (member_nfl_today_context_v1) is a proposal, not applied. Until it is reviewed
 * and live this stays false and no request is made: every row reads UNVERIFIED.
 */
export const NFL_TODAY_READ_LIVE = false;

const LABEL: Record<TodayStatus, string> = {
  FAVORABLE: "Favorable",
  NEUTRAL: "Neutral",
  CAUTION: "Caution",
  UNVERIFIED: "Unverified",
};

type Row = Parameters<typeof nflTodayIdentity>[0];

/**
 * Today's assessment for each displayed row, keyed by full leg key. Identity comes from the row
 * itself, never from a response or a player name, and each evaluation replaces the last.
 */
export function todayAssessments(rows: readonly Row[], response: unknown, now: number) {
  const expected: TodayIdentity[] = [];
  const unbound: string[] = [];
  for (const r of rows) {
    const id = nflTodayIdentity(r);
    if (id) expected.push(id);
    else unbound.push(r.leg_key);
  }
  const out = new Map<string, TodayAssessment>(nflTodaySnapshot(expected, response, now));
  // Without a member read there is no context at all: say so, rather than imply a mismatch.
  if (!NFL_TODAY_READ_LIVE || response == null)
    for (const [key, a] of out)
      if (a.status === "UNVERIFIED" && !a.evidence.length)
        out.set(key, {
          ...a,
          reason: "No verified matchup context for this exact line yet.",
          gaps: ["the member matchup read isn’t live yet, so nothing for today is checked"],
        });
  // A row whose identity can't be bound still gets a TODAY state, never a missing chip.
  for (const key of unbound)
    out.set(key, {
      status: "UNVERIFIED",
      reason: "This row's release, price or quote time can't be matched exactly.",
      assessedAt: Number.isFinite(now) ? new Date(now).toISOString() : null,
      publishedAt: null,
      quoteAsOf: null,
      evidence: [],
      gaps: ["Exact release, line and quote identity"],
      label: "Published matchup context · verification incomplete",
    });
  return out;
}

export function TodayChip({ today }: { today?: TodayAssessment }) {
  const status = today?.status ?? "UNVERIFIED";
  return (
    <span className="vq-tday-chip" data-status={status.toLowerCase()}>
      Today · {LABEL[status]}
    </span>
  );
}

const et = (at: string | null) =>
  at
    ? new Date(at).toLocaleString("en-US", {
        timeZone: "America/New_York",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }) + " ET"
    : null;

/** Reason, evidence, gaps and their times. Kept apart from the L5 gauge and the action buttons. */
export function TodayDetails({ today }: { today?: TodayAssessment }) {
  const status = today?.status ?? "UNVERIFIED";
  const quote = et(today?.quoteAsOf ?? null);
  // Gaps are listed once, without repeating the reason line or doubling end punctuation.
  const reason = (today?.reason ?? "").replace(/\.$/, "");
  const gaps = [...new Set((today?.gaps ?? []).map((g) => g.trim().replace(/\.$/, "")))].filter((g) => g && g !== reason);
  return (
    <details className="vq-tday-detail" data-status={status.toLowerCase()}>
      <summary>
        <TodayChip today={today} /> <span>{today?.reason ?? "Current matchup evidence is incomplete."}</span>
      </summary>
      {today?.evidence.length ? (
        <ul aria-label="Evidence">
          {today.evidence.map((e) => (
            <li key={e.id}>
              <b>{e.label}</b> {e.value}
              {e.observedAt ? <small> · observed {et(e.observedAt)}</small> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {gaps.length ? (
        <p>
          <small>Not yet verified: {gaps.join("; ")}.</small>
        </p>
      ) : null}
      <p>
        <small>
          {quote ? `Quote time ${quote}. ` : "No verified quote time. "}
          {today?.publishedAt ? `Published ${et(today.publishedAt)}. ` : ""}
          {today?.assessedAt ? `Checked ${et(today.assessedAt)}.` : ""}
        </small>
      </p>
      <p>
        <small>
          L5 is the player’s last five games. Today is matchup context and how much of it is
          verified. Neither is an Oddsmaker verdict or a reason to add a leg.
        </small>
      </p>
    </details>
  );
}

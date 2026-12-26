import type { LiveSummary } from "./live-game";
import type { LiveSport } from "./live-scores";

export const LIVE_ACTION_MAX_AGE_MS = 45000;
export type HubState = {
  key: string;
  summary: LiveSummary | null;
  status: "loading" | "ready" | "unavailable";
};

export const initialHub = (key: string): HubState => ({
  key,
  summary: null,
  status: "loading",
});

function receivedAt(summary: LiveSummary | null) {
  return Date.parse(summary?.sourceReceivedAt || "");
}

function fresh(summary: LiveSummary, now: number) {
  const age = now - receivedAt(summary);
  return age >= 0 && age < LIVE_ACTION_MAX_AGE_MS;
}

export function liveActionsAllowed(state: HubState, now: number) {
  return (
    state.status === "ready" &&
    state.summary?.state === "in" &&
    fresh(state.summary, now)
  );
}

/** Retain the last exact-game display; retained data never authorizes live actions. */
export function applyHubResponse(
  previous: HubState,
  key: string,
  sport: LiveSport,
  providerId: string | null,
  response: { ok: boolean; summary?: LiveSummary | null },
  now: number,
): HubState {
  const prior = previous.key === key ? previous : initialHub(key);
  const next = response.summary;
  const hold = (): HubState => ({ ...prior, status: "unavailable" });
  if (!response.ok) return hold();
  if (!next) return prior.summary ? hold() : { ...prior, status: "ready" };
  if (
    !next.away ||
    !next.home ||
    !["pre", "in", "post"].includes(next.state) ||
    next.sport !== sport ||
    !next.eventId ||
    !/^\d{1,15}$/.test(next.eventId) ||
    (providerId && next.eventId !== providerId) ||
    (prior.summary && next.eventId !== prior.summary.eventId)
  )
    return hold();
  if (prior.summary?.state === "post" && next.state !== "post") return hold();
  if (prior.summary?.state === "in" && next.state === "pre") return hold();
  const previousAt = receivedAt(prior.summary),
    nextAt = receivedAt(next);
  if (
    Number.isFinite(previousAt) &&
    (!Number.isFinite(nextAt) || nextAt < previousAt)
  )
    return hold();
  // Transport receipt time is not a provider correction clock; a changed final
  // needs corroboration outside this polling view, not silent replacement.
  if (
    prior.summary?.state === "post" &&
    (prior.summary.away.score !== next.away.score ||
      prior.summary.home.score !== next.home.score)
  )
    return hold();
  if (next.state === "in" && !fresh(next, now))
    return prior.summary
      ? hold()
      : { key, summary: next, status: "unavailable" };
  return { key, summary: next, status: "ready" };
}

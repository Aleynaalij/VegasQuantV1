/**
 * A shared pause for PropLine after it refuses a request with HTTP 429 (rate limit or exhausted
 * quota). Every caller (live-sync each minute, boxing-sync) checks the pause before asking, so a
 * refusing account is asked about once an hour instead of twice a minute. The pause is a
 * feed_runs row (provider "PropLine", status "rate_limited"), which the admin feed health shows.
 *
 * Length: the provider's Retry-After when it sends one; otherwise 5 minutes, doubling while
 * refusals continue right after each pause, up to an hour. The first success after a refusal
 * records a "recovered" row, which ends the streak: the next refusal starts again at 5 minutes.
 */

export const PROPLINE_PROVIDER = "PropLine";
export const FIRST_PAUSE = 5 * 60000;
export const MAX_PAUSE = 60 * 60000;
/** A Retry-After longer than this is treated as this (the cron keeps checking hourly at worst). */
const MAX_RETRY_AFTER = 6 * 3600000;

/** HTTP 429 from PropLine. Carries only the parsed wait, never a body or header text. */
export class PropLineLimited extends Error {
  constructor(public retryAfter: number | null) {
    super("PropLine request failed (HTTP 429)");
  }
}

/** Retry-After as milliseconds: delta-seconds or an HTTP date; null when absent or unusable. */
export function retryAfterMs(value: string | null, now: number): number | null {
  const v = value?.trim();
  if (!v) return null;
  const ms = /^\d{1,7}$/.test(v) ? Number(v) * 1000 : Date.parse(v) - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return Math.min(Math.max(ms, 60000), MAX_RETRY_AFTER);
}

export type Pause = { until: number; pause: number };

/** The pause stored in a feed_runs details object, when it is well formed. */
export function readPauseDetails(details: unknown): Pause | null {
  const d = details as Record<string, unknown> | null;
  const until = Date.parse(String(d?.until ?? ""));
  const pause = Number(d?.pause_ms);
  return Number.isFinite(until) && Number.isFinite(pause) && pause > 0
    ? { until, pause }
    : null;
}

/**
 * The next pause after a refusal at `now`. A refusal soon after the previous pause ended (within
 * that pause's length) continues the streak and doubles it.
 */
export function nextPause(
  prev: Pause | null,
  retryAfter: number | null,
  now: number,
): Pause {
  const streak = prev !== null && now - prev.until < prev.pause;
  let pause = streak ? Math.min(prev.pause * 2, MAX_PAUSE) : FIRST_PAUSE;
  if (retryAfter !== null) pause = Math.max(pause, retryAfter);
  return { until: now + pause, pause };
}

// deno-lint-ignore no-explicit-any
type Db = { from: (t: string) => any };

/** The latest recorded pause (it may already be over), or null once a success followed it. */
export async function latestPause(db: Db): Promise<Pause | null> {
  const r = await db
    .from("feed_runs")
    .select("status,details")
    .eq("provider", PROPLINE_PROVIDER)
    .in("status", ["rate_limited", "recovered"])
    .order("created_at", { ascending: false })
    .limit(1);
  if (r.error) throw Error(r.error.message);
  const row = r.data?.[0];
  return row?.status === "rate_limited" ? readPauseDetails(row.details) : null;
}

/**
 * Whether PropLine may be asked now: `until` while a pause runs; `pending` when a refusal has no
 * success after it yet (the caller then records its first success with recordRecovery).
 */
export async function propLineGate(
  db: Db,
  now: number,
): Promise<{ until: number | null; pending: boolean }> {
  const p = await latestPause(db);
  return { until: p && p.until > now ? p.until : null, pending: p !== null };
}

/** When PropLine may be asked again, or null when it may be asked now. */
export async function pausedUntil(db: Db, now: number): Promise<number | null> {
  return (await propLineGate(db, now)).until;
}

/** Records the first success after a refusal, ending the refusal streak. */
export async function recordRecovery(db: Db, caller: string): Promise<void> {
  const r = await db.from("feed_runs").insert({
    provider: PROPLINE_PROVIDER,
    status: "recovered",
    details: { caller },
  });
  if (r.error) throw Error(r.error.message);
}

/** Records a refusal and returns the pause it starts. */
export async function recordRefusal(
  db: Db,
  caller: string,
  retryAfter: number | null,
  now: number,
): Promise<Pause> {
  const next = nextPause(await latestPause(db), retryAfter, now);
  const r = await db.from("feed_runs").insert({
    provider: PROPLINE_PROVIDER,
    status: "rate_limited",
    details: {
      caller,
      http: 429,
      until: new Date(next.until).toISOString(),
      pause_ms: next.pause,
      retry_after_ms: retryAfter,
    },
  });
  if (r.error) throw Error(r.error.message);
  console.warn(
    `${caller}: PropLine refused (HTTP 429); pausing PropLine requests ${Math.round(next.pause / 60000)} min`,
  );
  return next;
}

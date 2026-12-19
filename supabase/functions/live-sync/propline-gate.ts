/**
 * A shared pause for PropLine after it refuses a request with HTTP 429 (rate limit or exhausted
 * quota). Every caller (live-sync each minute, boxing-sync, fight-sync and sports-sync's EPL board)
 * checks the pause before asking, so a refusing account is asked about once an hour instead of
 * twice a minute. The pause is a feed_runs row (provider "PropLine", status "rate_limited"), which
 * the admin feed health shows.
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

/* ---------------------------------------------------------------------------------------------
 * Daily budget. PropLine allows a fixed number of requests per UTC day, then refuses everything
 * until midnight UTC. Every caller counts its requests (propline_spend); the live board spreads
 * what is left of the day's allowance over the minutes until the reset, keeping a reserve for the
 * pregame callers (EPL board, UFC and boxing lines: about 200 requests a day).
 * ------------------------------------------------------------------------------------------- */

export const PREGAME_RESERVE = 200;
const DAY = 86400000;

/** Quota-looking response headers, numbers only (their period is undocumented: shown, not used). */
const QUOTA_HEADERS = [
  "x-requests-remaining",
  "x-requests-used",
  "x-requests-last",
  "x-ratelimit-limit",
  "x-ratelimit-remaining",
  "x-ratelimit-reset",
];
export function quotaHeaders(h: Headers): Record<string, number> | null {
  const out: Record<string, number> = {};
  for (const name of QUOTA_HEADERS) {
    const v = h.get(name)?.trim();
    if (v && /^\d{1,10}$/.test(v)) out[name] = Number(v);
  }
  return Object.keys(out).length ? out : null;
}

/** The latest quota headers a PropLine reader saw in this invocation (read once by the caller). */
let seen: Record<string, number> | null = null;
export function observeQuota(h: Headers) {
  seen = quotaHeaders(h) ?? seen;
}
export function takeQuota() {
  const q = seen;
  seen = null;
  return q;
}

export type Budget = { requests: number; learned_limit: number | null };

/** Counts requests sent to PropLine today. Never throws: counting must not stop the quotes. */
export async function noteRequests(
  // deno-lint-ignore no-explicit-any
  db: { rpc: (n: string, a: Record<string, unknown>) => any },
  requests: number,
  refused = false,
): Promise<Budget | null> {
  if (requests <= 0 && !refused) return null;
  try {
    const r = await db.rpc("propline_spend", {
      p_requests: requests,
      p_refused: refused,
      p_quota: takeQuota(),
    });
    return r.error ? null : (r.data as Budget);
  } catch {
    return null;
  }
}

/** The day's allowance: PROPLINE_DAILY_LIMIT when set (a positive integer), else the learned one. */
export function dailyLimit(env: string | undefined, b: Budget | null) {
  const set = env?.trim();
  if (set && /^\d{1,7}$/.test(set) && Number(set) > 0) return Number(set);
  const l = b?.learned_limit;
  return typeof l === "number" && Number.isInteger(l) && l > 0 ? l : null;
}

/**
 * How many minutes apart the live board may read PropLine now, so that `liveSports` requests per
 * read last until midnight UTC; null when the allowance is unknown (read every minute), Infinity
 * when nothing is left beyond the pregame reserve.
 */
export function liveInterval(
  limit: number | null,
  requestsToday: number,
  liveSports: number,
  now: number,
): number | null {
  if (limit === null) return null;
  if (liveSports <= 0) return 1;
  const left = Math.max(1, Math.ceil((DAY - (now % DAY)) / 60000));
  const reserve = Math.ceil((PREGAME_RESERVE * left) / 1440);
  const allowance = limit - requestsToday - reserve;
  if (allowance < liveSports) return Infinity;
  return Math.max(1, Math.ceil((liveSports * left) / allowance));
}

/** Whether this minute is one of the live board's reading minutes at that interval. */
export const readingMinute = (interval: number | null, now: number) =>
  interval === null ||
  (Number.isFinite(interval) && Math.floor(now / 60000) % interval === 0);

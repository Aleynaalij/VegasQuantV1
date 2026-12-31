/**
 * Vegas Quant Live viewer model on the VQL-001 v2 contract (#670, `src/lib/vq-live-directory-contract.ts`).
 * The server projects its authorized rows with `projectLiveDirectory`; the browser only re-checks the
 * shape it receives (anything malformed is treated as an unavailable directory, never guessed at) and
 * turns each item into what a viewer sees. LIVE lasts only as long as the contract's receipt, counted
 * from when the request started on the monotonic clock (`remainingReceiptMs`), never re-anchored.
 */
import {
  DIRECTORY_PLAYER_TTL_MS, LIVE_EVIDENCE_TTL_MS, VQ_LIVE_DIRECTORY_VERSION, remainingReceiptMs,
  type DirectoryPlayerLease, type DirectoryStatus, type LiveDirectory, type LiveDirectoryItem,
} from "@/lib/vq-live-directory-contract";
import { youtubeVideoId, zoneBroadcastLinks } from "@/lib/zone-live-broadcast";

export type { DirectoryPlayerLease, LiveDirectory, LiveDirectoryItem };

/** A directory exactly as received, with the monotonic time its request started. */
export type Snapshot = { directory: LiveDirectory; requestStartMono: number };

/** What a viewer sees. `unknown` is the contract's broadcast-window, or LIVE whose receipt ran out. */
export type LiveDisplay = "scheduled" | "live" | "unknown" | "unavailable";
export const DISPLAY_LABEL: Record<LiveDisplay, string> = {
  scheduled: "Scheduled",
  live: "Live",
  unknown: "Status unknown",
  unavailable: "Unavailable",
};

const STATUSES: readonly DirectoryStatus[] = ["scheduled", "broadcast-window", "live", "unavailable"];
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CHANNEL = /^https:\/\/www\.youtube\.com\/channel\/UC[A-Za-z0-9_-]{22}$/;
const isTime = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isText = (v: unknown, max = 160): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= max && v.trim() === v && !/[\u0000-\u001f\u007f]/.test(v);
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function parseItem(v: unknown, checkedAtMs: number): LiveDirectoryItem | null {
  if (!isObject(v)) return null;
  const { occurrenceId, creatorId, showId, showSlug, showTitle, creatorName, creatorChannelUrl, description, sport,
    startsAtMs, endsAtMs, featured, status, liveValidUntilMs, videoId, sourceRevision, watchUrl } = v;
  if (typeof occurrenceId !== "string" || !ID.test(occurrenceId) || typeof creatorId !== "string" || !ID.test(creatorId) ||
      typeof showId !== "string" || !ID.test(showId) || typeof showSlug !== "string" || !SLUG.test(showSlug) || showSlug.length > 80 ||
      !isText(showTitle) || !isText(creatorName) || !(creatorChannelUrl === null || (typeof creatorChannelUrl === "string" && CHANNEL.test(creatorChannelUrl))) ||
      !(description === null || isText(description)) || !(sport === null || isText(sport)) ||
      !isTime(startsAtMs) || !isTime(endsAtMs) || endsAtMs <= startsAtMs || typeof featured !== "boolean" ||
      !STATUSES.includes(status as DirectoryStatus) || typeof sourceRevision !== "number" || !Number.isSafeInteger(sourceRevision) || sourceRevision <= 0) return null;
  // Video and link: none when unavailable; otherwise a valid ID whose official watch link matches.
  if (status === "unavailable" ? videoId !== null || watchUrl !== null
      : !youtubeVideoId(videoId) || watchUrl !== zoneBroadcastLinks(videoId)?.watch) return null;
  // A LIVE receipt exists only on live items and never reaches past the contract's 30 s window.
  if (status === "live" ? !isTime(liveValidUntilMs) || liveValidUntilMs <= checkedAtMs || liveValidUntilMs - checkedAtMs > LIVE_EVIDENCE_TTL_MS
      : liveValidUntilMs !== null) return null;
  return {
    occurrenceId, creatorId, showId, showSlug, showTitle, creatorName, creatorChannelUrl: creatorChannelUrl as string | null,
    description: description as string | null, sport: sport as string | null, startsAtMs, endsAtMs, featured,
    status: status as DirectoryStatus, liveValidUntilMs: liveValidUntilMs as number | null,
    videoId: videoId as string | null, sourceRevision, watchUrl: watchUrl as string | null,
  };
}

/**
 * Re-check a directory received over the network. `null` (and anything malformed, duplicated or of
 * another version) means the directory is unavailable; an empty `items` list means nothing is on.
 */
export function parseDirectory(json: unknown): LiveDirectory | null {
  if (!isObject(json) || json.version !== VQ_LIVE_DIRECTORY_VERSION || !isTime(json.checkedAtMs) || !Array.isArray(json.items)) return null;
  const checkedAtMs = json.checkedAtMs;
  const items: LiveDirectoryItem[] = [];
  const seen = new Set<string>();
  for (const raw of json.items) {
    const item = parseItem(raw, checkedAtMs);
    if (!item || seen.has(item.occurrenceId)) return null;
    seen.add(item.occurrenceId);
    items.push(item);
  }
  let featured: LiveDirectoryItem | null = null;
  if (json.featured !== null) {
    if (!isObject(json.featured)) return null;
    const wanted = json.featured.occurrenceId;
    featured = items.find((i) => i.occurrenceId === wanted && i.featured) ?? null;
    if (!featured) return null;
  }
  items.sort((a, b) => a.startsAtMs - b.startsAtMs || a.occurrenceId.localeCompare(b.occurrenceId));
  return { version: VQ_LIVE_DIRECTORY_VERSION, checkedAtMs, items, featured };
}

/**
 * Server time as best known: the snapshot time plus monotonic time since its request STARTED. Used
 * only to move things in the safe direction (a scheduled show past its start reads Status unknown,
 * a finished one leaves the guide); it never extends a LIVE receipt.
 */
export const serverNow = (s: Snapshot, nowMono: number) => s.directory.checkedAtMs + Math.max(0, nowMono - s.requestStartMono);

/** Milliseconds of LIVE left on an item's receipt; 0 for anything not live. */
export function liveRemaining(s: Snapshot, item: LiveDirectoryItem, nowMono: number): number {
  if (item.status !== "live" || item.liveValidUntilMs === null) return 0;
  return remainingReceiptMs(s.directory.checkedAtMs, item.liveValidUntilMs, s.requestStartMono, nowMono, LIVE_EVIDENCE_TTL_MS);
}

export function displayFor(s: Snapshot, item: LiveDirectoryItem, nowMono: number): LiveDisplay {
  switch (item.status) {
    case "unavailable": return "unavailable";
    case "live": return liveRemaining(s, item, nowMono) > 0 ? "live" : "unknown";
    case "scheduled": return serverNow(s, nowMono) >= item.startsAtMs ? "unknown" : "scheduled";
    default: return "unknown";
  }
}

/** Items still on the guide at this moment (a show whose window ended drops off until the next read). */
export const onGuide = (s: Snapshot, nowMono: number) => s.directory.items.filter((i) => i.endsAtMs > serverNow(s, nowMono));

/** The featured item the server chose, if it is still on the guide. Never chosen in the browser. */
export function featuredItem(s: Snapshot, nowMono: number): LiveDirectoryItem | null {
  const f = s.directory.featured;
  return f && f.endsAtMs > serverNow(s, nowMono) ? f : null;
}

/** A show page: its items on the guide, and the one for the player (live, else soonest). */
export function showItems(s: Snapshot, slug: string, nowMono: number) {
  const items = onGuide(s, nowMono).filter((i) => i.showSlug === slug);
  const current = items.find((i) => displayFor(s, i, nowMono) === "live") ?? items[0] ?? null;
  return { items, current };
}

/** A player lease as received, with the monotonic time its request started. */
export type HeldLease = { lease: DirectoryPlayerLease; requestStartMono: number };

/** Re-check a lease received for `item`: same occurrence, video and revision, at most the contract's 15 s. */
export function parseLease(json: unknown, item: LiveDirectoryItem): DirectoryPlayerLease | null {
  if (!isObject(json)) return null;
  const { occurrenceId, videoId, sourceRevision, checkedAtMs, validUntilMs } = json;
  if (occurrenceId !== item.occurrenceId || videoId !== item.videoId || !youtubeVideoId(videoId) || sourceRevision !== item.sourceRevision ||
      !isTime(checkedAtMs) || !isTime(validUntilMs) || validUntilMs <= checkedAtMs ||
      validUntilMs - checkedAtMs > DIRECTORY_PLAYER_TTL_MS || validUntilMs > item.endsAtMs) return null;
  return { occurrenceId, videoId, sourceRevision, checkedAtMs, validUntilMs };
}

export const leaseRemaining = (h: HeldLease, nowMono: number) =>
  remainingReceiptMs(h.lease.checkedAtMs, h.lease.validUntilMs, h.requestStartMono, nowMono, DIRECTORY_PLAYER_TTL_MS);

export const ET = "America/New_York";
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: ET, year: "numeric", month: "2-digit", day: "2-digit" });
const dayLabel = new Intl.DateTimeFormat("en-US", { timeZone: ET, weekday: "short", month: "short", day: "numeric" });
const clock = new Intl.DateTimeFormat("en-US", { timeZone: ET, hour: "numeric", minute: "2-digit" });
export const etDay = (ms: number) => dayLabel.format(ms);
export const etTime = (ms: number) => `${clock.format(ms)} ET`;
export const etWhen = (ms: number) => `${dayLabel.format(ms)} · ${clock.format(ms)} ET`;
export const isoUtc = (ms: number) => new Date(ms).toISOString();

/** Guide items grouped by Eastern calendar day, in order. */
export function guideDays(items: LiveDirectoryItem[]): { key: string; label: string; items: LiveDirectoryItem[] }[] {
  const days = new Map<string, { key: string; label: string; items: LiveDirectoryItem[] }>();
  for (const item of items) {
    const key = dayKey.format(item.startsAtMs);
    if (!days.has(key)) days.set(key, { key, label: etDay(item.startsAtMs), items: [] });
    days.get(key)!.items.push(item);
  }
  return [...days.values()];
}

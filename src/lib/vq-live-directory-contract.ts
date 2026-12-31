/** Draft pure VQ Live read/lease contract. Authorized server inputs only.
 * No network, persistence, signing, access boundary or runtime activation.
 */
import { youtubeVideoId, zoneBroadcastLinks } from "./zone-live-broadcast.ts";

export const VQ_LIVE_DIRECTORY_VERSION = "vq-live-directory/2" as const;
const HOUR = 3_600_000;
const MAX_LOOKAHEAD = 30 * 24 * HOUR;
export const LIVE_EVIDENCE_TTL_MS = 30_000;
export const DIRECTORY_PLAYER_TTL_MS = 15_000; // existing #668 maximum
const MAX_ROWS = 500;

export type DirectoryStatus = "scheduled" | "broadcast-window" | "live" | "unavailable";
export type LiveDirectoryItem = {
  occurrenceId: string;
  creatorId: string;
  showId: string;
  showSlug: string;
  showTitle: string;
  creatorName: string;
  creatorChannelUrl: string | null;
  description: string | null;
  sport: string | null;
  startsAtMs: number;
  endsAtMs: number;
  featured: boolean;
  status: DirectoryStatus;
  liveValidUntilMs: number | null;
  videoId: string | null;
  sourceRevision: number;
  watchUrl: string | null;
};
export type LiveDirectory = {
  version: typeof VQ_LIVE_DIRECTORY_VERSION;
  checkedAtMs: number;
  items: LiveDirectoryItem[];
  featured: LiveDirectoryItem | null;
};
type Row = Record<string, unknown>;
const object = (value: unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);
const slug = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 80;
const id = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(value);
const text = (value: unknown): value is string => typeof value === "string" && value.trim() === value && value.length > 0 && value.length <= 160 && !/[\u0000-\u001f\u007f]/.test(value);
const time = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 8_640_000_000_000_000;
const revision = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const channelId = (value: unknown): value is string => typeof value === "string" && /^UC[A-Za-z0-9_-]{22}$/.test(value);
const optionalText = (value: unknown) => value == null || text(value);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
type Projection = { kind: "invalid" } | { kind: "excluded" | "item"; identity: { occurrenceId: string; showSlug: string; showId: string; creatorId: string; creatorName: string; showTitle: string; channel: string | null; description: string | null; sport: string | null }; item?: LiveDirectoryItem };

function project(value: unknown, checkedAtMs: number): Projection {
  if (!object(value)) return { kind: "invalid" };
  const { occurrenceId, creatorId, showId, showSlug, showTitle, creatorName, creatorChannelId,
    description, sport, startsAtMs, endsAtMs, featured, creatorApproved, showPublished,
    occurrencePublished, rightsApproved, hidden, state, videoId, sourceRevision, evidence } = value;
  if (!id(occurrenceId) || !id(creatorId) || !id(showId) || !slug(showSlug) || !text(showTitle) || !text(creatorName) ||
      (creatorChannelId != null && !channelId(creatorChannelId)) || !optionalText(description) || !optionalText(sport) ||
      !time(startsAtMs) || !time(endsAtMs) || endsAtMs <= startsAtMs || endsAtMs - startsAtMs > 12 * HOUR ||
      typeof featured !== "boolean" || ![creatorApproved, showPublished, occurrencePublished, rightsApproved, hidden].every(v => typeof v === "boolean") ||
      !["scheduled", "unavailable", "canceled", "ended"].some(s => state === s) ||
      !revision(sourceRevision)) return { kind: "invalid" };
  const channel = channelId(creatorChannelId) ? "https://www.youtube.com/channel/" + creatorChannelId : null;
  const identity = { occurrenceId, showSlug, showId, creatorId, creatorName, showTitle, channel,
    description: text(description) ? description : null, sport: text(sport) ? sport : null };
  // Legitimate exclusion is distinct from malformed input. Missing video is permitted
  // only for a non-published/ineligible/terminal row; malformed non-null IDs always fail.
  if (videoId != null && !youtubeVideoId(videoId)) return { kind: "invalid" };
  if (creatorApproved !== true || showPublished !== true || occurrencePublished !== true ||
      rightsApproved !== true || hidden !== false || state === "canceled" || state === "ended" ||
      endsAtMs <= checkedAtMs || startsAtMs > checkedAtMs + MAX_LOOKAHEAD) return { kind: "excluded", identity };
  if (!youtubeVideoId(videoId)) return { kind: "invalid" };

  const observed = object(evidence) ? evidence.observedAtMs : undefined;
  const expiry = time(observed) ? Math.min(endsAtMs, observed + LIVE_EVIDENCE_TTL_MS) : 0;
  const freshEvidence = object(evidence) && evidence.occurrenceId === occurrenceId &&
    evidence.videoId === videoId && evidence.sourceRevision === sourceRevision &&
    time(observed) && observed >= startsAtMs && observed <= checkedAtMs && checkedAtMs < expiry &&
    (evidence.source === "provider" || evidence.source === "approved-operator");
  let status: DirectoryStatus;
  if (state === "unavailable" || (freshEvidence && object(evidence) && evidence.status === "unavailable")) status = "unavailable";
  else if (checkedAtMs < startsAtMs) status = "scheduled";
  else if (freshEvidence && object(evidence) && evidence.status === "live") status = "live";
  else status = "broadcast-window";
  return { kind: "item", identity, item: {
    occurrenceId, creatorId, showId, showSlug, showTitle, creatorName, creatorChannelUrl: channel,
    description: identity.description, sport: identity.sport, startsAtMs, endsAtMs, featured, status,
    liveValidUntilMs: status === "live" ? expiry : null,
    videoId: status === "unavailable" ? null : videoId, sourceRevision, watchUrl: status === "unavailable" ? null : zoneBroadcastLinks(videoId)?.watch ?? null,
  }};
}

/** Fail closed on any malformed row or ambiguous joined identity, including excluded rows. */
export function projectLiveDirectory(rows: unknown, checkedAtMs: number): LiveDirectory | null {
  if (!time(checkedAtMs) || !Array.isArray(rows) || rows.length > MAX_ROWS) return null;
  const items: LiveDirectoryItem[] = [];
  const seen = new Set<string>();
  const slugs = new Map<string, string>(), shows = new Map<string, unknown>(), creators = new Map<string, unknown>();
  for (const row of rows) {
    const projected = project(row, checkedAtMs);
    if (projected.kind === "invalid") return null;
    const i = projected.identity;
    if (seen.has(i.occurrenceId)) return null;
    seen.add(i.occurrenceId);
    const show = [i.showSlug, i.creatorId, i.showTitle, i.description, i.sport];
    const creator = [i.creatorName, i.channel];
    if ((slugs.has(i.showSlug) && slugs.get(i.showSlug) !== i.showId) ||
        (shows.has(i.showId) && !same(shows.get(i.showId), show)) ||
        (creators.has(i.creatorId) && !same(creators.get(i.creatorId), creator))) return null;
    slugs.set(i.showSlug, i.showId); shows.set(i.showId, show); creators.set(i.creatorId, creator);
    if (projected.item) items.push(projected.item);
  }
  items.sort((a, b) => a.startsAtMs - b.startsAtMs || a.occurrenceId.localeCompare(b.occurrenceId));
  const featuredRows = items.filter(item => item.featured);
  const conflict = featuredRows.some((a, index) => featuredRows.slice(index + 1)
    .some(b => a.startsAtMs < b.endsAtMs && b.startsAtMs < a.endsAtMs));
  const current = featuredRows.filter(item => item.startsAtMs <= checkedAtMs && item.status !== "unavailable");
  const next = featuredRows.filter(item => item.startsAtMs > checkedAtMs && item.status === "scheduled");
  const featured = conflict ? null : current.length === 1 ? current[0] :
    current.length === 0 ? next[0] ?? null : null;
  return { version: VQ_LIVE_DIRECTORY_VERSION, checkedAtMs, items, featured };
}

/** Subtract the entire monotonic request duration (including transport) conservatively.
 * Capture requestStart before fetch; use the SAME monotonic clock until expiry.
 * Discard on hide/navigation, stop, missing response or invalid clock; never re-anchor.
 */
export function remainingReceiptMs(checkedAtMs: number, validUntilMs: number,
    requestStartMonoMs: number, nowMonoMs: number, maxTtlMs: number): number {
  if (!time(checkedAtMs) || !time(validUntilMs) || !Number.isFinite(requestStartMonoMs) ||
      !Number.isFinite(nowMonoMs) || requestStartMonoMs < 0 || nowMonoMs < requestStartMonoMs ||
      !Number.isFinite(maxTtlMs) || maxTtlMs <= 0 || validUntilMs - checkedAtMs > maxTtlMs) return 0;
  return Math.max(0, validUntilMs - checkedAtMs - (nowMonoMs - requestStartMonoMs));
}

export type DirectoryPlayerLease = {
  occurrenceId: string; videoId: string; sourceRevision: number;
  checkedAtMs: number; validUntilMs: number;
};

/** Pure validator, NOT a playback endpoint. An independent authorized server playback
 * receipt from the current stop/rights ledger is mandatory; public metadata never grants
 * a lease. Caller must derive ageAck from explicit current-session acknowledgement,
 * check current flag/rights and provide a fresh trusted joined snapshot and receipt.
 */
export function projectDirectoryPlayerLease(rows: unknown, checkedAtMs: number, request: unknown,
    trustedPlaybackReceipt: unknown): DirectoryPlayerLease | null {
  if (!object(request) || request.ageAcknowledged !== true || !id(request.occurrenceId) ||
      !youtubeVideoId(request.videoId) || !revision(request.sourceRevision) || !object(trustedPlaybackReceipt)) return null;
  const dir = projectLiveDirectory(rows, checkedAtMs);
  const item = dir?.items.find(i => i.occurrenceId === request.occurrenceId);
  if (!item || item.videoId !== request.videoId || item.sourceRevision !== request.sourceRevision ||
      (item.status !== "broadcast-window" && item.status !== "live")) return null;
  const r = trustedPlaybackReceipt;
  if (r.approved !== true || r.stopped !== false || r.occurrenceId !== item.occurrenceId ||
      r.videoId !== item.videoId || r.sourceRevision !== item.sourceRevision ||
      !time(r.checkedAtMs) || r.checkedAtMs < item.startsAtMs || r.checkedAtMs > checkedAtMs ||
      !time(r.validUntilMs) || r.validUntilMs <= checkedAtMs || r.validUntilMs <= r.checkedAtMs ||
      r.validUntilMs - r.checkedAtMs > DIRECTORY_PLAYER_TTL_MS) return null;
  return { occurrenceId: item.occurrenceId, videoId: item.videoId, sourceRevision: item.sourceRevision,
    checkedAtMs, validUntilMs: Math.min(item.endsAtMs, r.validUntilMs) };
}

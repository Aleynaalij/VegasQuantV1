/** Proposed VQ Live directory read model. Pure; no network, database or runtime wiring.
 * Inputs must come from the server's authorized, rights-reviewed join, never client claims.
 * Existing Zone broadcast runtime remains authoritative for player leases/stop.
 */
import { youtubeVideoId, zoneBroadcastLinks } from "./zone-live-broadcast.ts";

export const VQ_LIVE_DIRECTORY_VERSION = "vq-live-directory/1" as const;
const HOUR = 3_600_000;
const MAX_LOOKAHEAD = 30 * 24 * HOUR;
const LIVE_EVIDENCE_TTL_MS = 30_000;
const MAX_ROWS = 500;

export type DirectoryStatus = "scheduled" | "broadcast-window" | "live" | "unavailable";
export type LiveDirectoryItem = {
  occurrenceId: string;
  showSlug: string;
  showTitle: string;
  creatorName: string;
  startsAtMs: number;
  endsAtMs: number;
  featured: boolean;
  status: DirectoryStatus;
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

function project(value: unknown, checkedAtMs: number): LiveDirectoryItem | null {
  if (!object(value)) return null;
  const { occurrenceId, showSlug, showTitle, creatorName, startsAtMs, endsAtMs, featured,
    creatorApproved, showPublished, occurrencePublished, rightsApproved, hidden,
    state, videoId, sourceRevision, evidence } = value;
  if (!id(occurrenceId) || !slug(showSlug) || !text(showTitle) || !text(creatorName) ||
      !time(startsAtMs) || !time(endsAtMs) || endsAtMs <= startsAtMs ||
      endsAtMs - startsAtMs > 12 * HOUR || startsAtMs > checkedAtMs + MAX_LOOKAHEAD ||
      endsAtMs <= checkedAtMs || typeof featured !== "boolean" ||
      creatorApproved !== true || showPublished !== true || occurrencePublished !== true ||
      rightsApproved !== true || hidden !== false || !youtubeVideoId(videoId) || !revision(sourceRevision) ||
      (state !== "scheduled" && state !== "unavailable")) return null;

  // A scheduled time never establishes actual provider status. Evidence must be issued
  // by the server and tied to exactly this occurrence, video and revision.
  const freshEvidence = object(evidence) && evidence.occurrenceId === occurrenceId &&
    evidence.videoId === videoId && evidence.sourceRevision === sourceRevision &&
    time(evidence.observedAtMs) && evidence.observedAtMs >= startsAtMs &&
    evidence.observedAtMs <= checkedAtMs && checkedAtMs - evidence.observedAtMs <= LIVE_EVIDENCE_TTL_MS &&
    (evidence.source === "provider" || evidence.source === "approved-operator");
  let status: DirectoryStatus;
  if (state === "unavailable" || (freshEvidence && evidence.status === "unavailable")) status = "unavailable";
  else if (checkedAtMs < startsAtMs) status = "scheduled";
  else if (freshEvidence && evidence.status === "live") status = "live";
  else status = "broadcast-window";
  return {
    occurrenceId, showSlug, showTitle, creatorName, startsAtMs, endsAtMs, featured, status,
    watchUrl: status === "unavailable" ? null : zoneBroadcastLinks(videoId)?.watch ?? null,
  };
}

/** Reject malformed snapshots/duplicates entirely; never expose private row fields.
 * Featured collisions are fail-closed (no chosen feature), not resolved by arbitrary ordering.
 * A watch URL is a link, not permission to mount an iframe. Player lease and access are separate.
 */
export function projectLiveDirectory(rows: unknown, checkedAtMs: number): LiveDirectory | null {
  if (!time(checkedAtMs) || !Array.isArray(rows) || rows.length > MAX_ROWS) return null;
  const items: LiveDirectoryItem[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (object(row) && id(row.occurrenceId)) {
      if (seen.has(row.occurrenceId)) return null;
      seen.add(row.occurrenceId);
    }
    const item = project(row, checkedAtMs);
    if (item) items.push(item);
  }
  items.sort((a, b) => a.startsAtMs - b.startsAtMs || a.occurrenceId.localeCompare(b.occurrenceId));
  const featuredRows = items.filter(item => item.featured);
  // Conflict even if a competing slot is unavailable: operator must resolve it.
  const conflict = featuredRows.some((a, index) => featuredRows.slice(index + 1)
    .some(b => a.startsAtMs < b.endsAtMs && b.startsAtMs < a.endsAtMs));
  const current = featuredRows.filter(item => item.startsAtMs <= checkedAtMs &&
    item.status !== "unavailable");
  const next = featuredRows.filter(item => item.startsAtMs > checkedAtMs && item.status === "scheduled");
  const featured = conflict ? null : current.length === 1 ? current[0] :
    current.length === 0 ? next[0] ?? null : null;
  return { version: VQ_LIVE_DIRECTORY_VERSION, checkedAtMs, items, featured };
}

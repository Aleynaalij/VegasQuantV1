/**
 * Vegas Quant Live: the read-side shape the viewer UI renders (#669, VQL-002).
 *
 * Placeholder until Codex's reviewed contract (src/lib/vq-live-directory-contract.ts, VQL-001)
 * lands: the pages take this view model, and an adapter from the contract will produce it. Nothing
 * here fetches, writes or accepts a URL: only an 11-character YouTube video ID and an allowlisted
 * channel address are ever turned into links.
 */
import { youtubeVideoId, zoneBroadcastLinks } from "@/lib/zone-live-broadcast";

/** As stored. `live` is a claim that still needs fresh evidence before the UI says LIVE. */
export type LiveState = "scheduled" | "live" | "ended" | "canceled" | "unavailable" | "unknown";
/** What the viewer is told. */
export type LiveDisplay = "scheduled" | "starting" | "live" | "ended" | "canceled" | "unavailable" | "unknown";

export type LiveOccurrence = {
  id: string;
  /** UTC epoch milliseconds. */
  startsAt: number;
  endsAt: number;
  state: LiveState;
  videoId?: string;
  /** When a provider check or an operator last confirmed `live` (UTC ms). */
  evidenceAt?: number;
};

export type LiveShow = {
  slug: string;
  title: string;
  creator: { name: string; channelUrl?: string };
  sport?: string;
  description?: string;
  occurrences: LiveOccurrence[];
};

export type LiveDirectory = {
  /** Server time the directory was read (UTC ms); the page clock counts on from here. */
  checkedAt: number;
  shows: LiveShow[];
};

/** Evidence older than this no longer supports a LIVE badge (30 s, as in the VQL-001 contract, #670). */
export const LIVE_EVIDENCE_MAX_AGE_MS = 30_000;
/** How long after the start a scheduled show reads "Starting" before it reads "Status unknown". */
export const STARTING_GRACE_MS = 15 * 60_000;

export function displayState(o: LiveOccurrence, now: number): LiveDisplay {
  if (!Number.isFinite(now) || !Number.isFinite(o.startsAt) || !Number.isFinite(o.endsAt) || o.endsAt <= o.startsAt) return "unknown";
  if (o.state === "canceled" || o.state === "unavailable" || o.state === "unknown") return o.state;
  if (o.state === "ended" || now >= o.endsAt) return "ended";
  if (o.state === "live") {
    const fresh = typeof o.evidenceAt === "number" && o.evidenceAt <= now && now - o.evidenceAt <= LIVE_EVIDENCE_MAX_AGE_MS;
    return fresh && now >= o.startsAt && youtubeVideoId(o.videoId) ? "live" : "unknown";
  }
  if (now < o.startsAt) return "scheduled";
  return now - o.startsAt <= STARTING_GRACE_MS ? "starting" : "unknown";
}

export const DISPLAY_LABEL: Record<LiveDisplay, string> = {
  scheduled: "Scheduled",
  starting: "Starting soon",
  live: "Live",
  ended: "Ended",
  canceled: "Canceled",
  unavailable: "Unavailable",
  unknown: "Status unknown",
};

const CHANNEL = /^https:\/\/www\.youtube\.com\/(?:@[A-Za-z0-9._-]{3,30}|channel\/UC[A-Za-z0-9_-]{22})$/;
/** Only an exact YouTube channel address; anything else gets no link. */
export function channelLink(url: string | undefined): string | null {
  return url && CHANNEL.test(url) ? url : null;
}
export function watchLink(videoId: string | undefined): string | null {
  return youtubeVideoId(videoId) ? zoneBroadcastLinks(videoId)!.watch : null;
}

const ET = "America/New_York";
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: ET, year: "numeric", month: "2-digit", day: "2-digit" });
const dayLabel = new Intl.DateTimeFormat("en-US", { timeZone: ET, weekday: "short", month: "short", day: "numeric" });
const clock = new Intl.DateTimeFormat("en-US", { timeZone: ET, hour: "numeric", minute: "2-digit" });
export const etDay = (ms: number) => dayLabel.format(ms);
export const etTime = (ms: number) => `${clock.format(ms)} ET`;
export const etWhen = (ms: number) => `${dayLabel.format(ms)} · ${clock.format(ms)} ET`;
export const isoUtc = (ms: number) => new Date(ms).toISOString();

export type GuideRow = { show: LiveShow; occurrence: LiveOccurrence; display: LiveDisplay };

/** Every occurrence that is live, coming up or ended within the last day, soonest first. */
export function guideRows(directory: LiveDirectory, now: number): GuideRow[] {
  const rows: GuideRow[] = [];
  for (const show of directory.shows) {
    for (const occurrence of show.occurrences) {
      if (occurrence.endsAt < now - 86_400_000) continue;
      rows.push({ show, occurrence, display: displayState(occurrence, now) });
    }
  }
  return rows.sort((a, b) => a.occurrence.startsAt - b.occurrence.startsAt || a.show.title.localeCompare(b.show.title));
}

/** Rows grouped by Eastern calendar day, in order. */
export function guideDays(rows: GuideRow[]): { key: string; label: string; rows: GuideRow[] }[] {
  const days = new Map<string, { key: string; label: string; rows: GuideRow[] }>();
  for (const row of rows) {
    const key = dayKey.format(row.occurrence.startsAt);
    if (!days.has(key)) days.set(key, { key, label: etDay(row.occurrence.startsAt), rows: [] });
    days.get(key)!.rows.push(row);
  }
  return [...days.values()];
}

/** The featured slot: a verified live show first, else the next one coming up. Never a guess. */
export function featured(rows: GuideRow[]): GuideRow | null {
  return rows.find((r) => r.display === "live")
    ?? rows.find((r) => r.display === "starting" || r.display === "scheduled")
    ?? null;
}

/** For a show page: the occurrence to put in the player (live, else next, else latest). */
export function currentOccurrence(show: LiveShow, now: number): { occurrence: LiveOccurrence; display: LiveDisplay } | null {
  const all = [...show.occurrences].sort((a, b) => a.startsAt - b.startsAt);
  const pick = all.find((o) => displayState(o, now) === "live")
    ?? all.find((o) => ["starting", "scheduled"].includes(displayState(o, now)))
    ?? all.at(-1);
  return pick ? { occurrence: pick, display: displayState(pick, now) } : null;
}

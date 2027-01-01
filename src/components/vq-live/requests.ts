/**
 * Directory and player-lease requests for the VQ Live viewer, kept free of React so they can be
 * unit-tested. Rules from the VQL-001 v2 review (#670, #671):
 * - Every request records its monotonic start; receipts count from there and are never re-anchored.
 * - A response is dropped if a newer request has been issued since it started (late response).
 * - A missing, failed or malformed response is "unavailable"; an empty list is a real empty guide.
 * - Hiding the page discards everything held; nothing stale is resurrected on return.
 */
import { parseDirectory, parseLease, type HeldLease, type LiveDirectoryItem, type Snapshot } from "./view-model";

export type DirectoryState = { kind: "loading" } | { kind: "unavailable" } | { kind: "ready"; snapshot: Snapshot };
/** Resolves with the directory JSON the server returned, `null` for an explicit unavailable answer. */
export type DirectoryLoad = () => Promise<unknown>;

export function createDirectoryRequester(load: DirectoryLoad, mono: () => number, set: (s: DirectoryState) => void) {
  let issued = 0;
  return {
    async refresh(): Promise<"applied" | "late"> {
      const mine = ++issued;
      const requestStartMono = mono();
      let json: unknown;
      try { json = await load(); } catch { json = null; }
      if (mine !== issued) return "late";
      const directory = parseDirectory(json);
      set(directory ? { kind: "ready", snapshot: { directory, requestStartMono } } : { kind: "unavailable" });
      return "applied";
    },
    /** Forget everything (page hidden or left); any response still in flight is dropped. */
    discard() {
      issued++;
      set({ kind: "loading" });
    },
  };
}

export type LeaseRequest = { occurrenceId: string; videoId: string; sourceRevision: number; ageAcknowledged: true };
/** Asks the server for a playback lease; resolves `null` when it refuses or the show was stopped. */
export type LeaseSource = (request: LeaseRequest) => Promise<unknown>;

export function createLeaseRequester(source: LeaseSource, mono: () => number) {
  let issued = 0;
  return {
    /** A lease for `item`, or null (refused, stopped, malformed). "late" when superseded. */
    async request(item: LiveDirectoryItem): Promise<HeldLease | null | "late"> {
      const mine = ++issued;
      if (!item.videoId) return null;
      const requestStartMono = mono();
      let json: unknown;
      try { json = await source({ occurrenceId: item.occurrenceId, videoId: item.videoId, sourceRevision: item.sourceRevision, ageAcknowledged: true }); }
      catch { json = null; }
      if (mine !== issued) return "late";
      const lease = parseLease(json, item);
      return lease ? { lease, requestStartMono } : null;
    },
    cancel() { issued++; },
  };
}

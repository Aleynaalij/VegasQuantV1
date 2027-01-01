/**
 * Synthetic Vegas Quant Live server for the local design preview and smoke test only: fictional
 * shows, hosts, channels and IDs, projected through the real VQL-001 v2 contract functions on a
 * simulated server clock. Never imported by a production route (/live passes no lease source and
 * no fixture loader). The playback receipts below are fixtures standing in for the server's
 * authorized stop/rights ledger so the player's lease handling can be exercised locally.
 */
import { projectDirectoryPlayerLease, projectLiveDirectory } from "@/lib/vq-live-directory-contract";
import type { DirectoryLoad, LeaseSource } from "./requests";

export const FIXTURE_NOW = Date.parse("2026-12-31T01:10:00Z");
export const SCENARIOS = ["guide", "upnext", "stale", "unavailable", "empty", "error", "malformed", "expire", "late", "stop", "lapse"] as const;
export type Scenario = (typeof SCENARIOS)[number];
const m = 60_000;
const h = 60 * m;
const channel = (n: string) => ("VQsampleHost" + n).padEnd(22, "0");

type Row = Record<string, unknown>;
function row(o: { occ: string; show: string; slug: string; title: string; creator: string; host: string; sport: string | null; desc: string | null;
  start: number; end: number; video: string; featured?: boolean; state?: string; evidenceAge?: number | null; evidenceStatus?: string }, now: number): Row {
  const base = FIXTURE_NOW;
  return {
    occurrenceId: o.occ, creatorId: o.creator, showId: o.show, showSlug: o.slug, showTitle: o.title, creatorName: o.host,
    creatorChannelId: "UC" + channel(o.creator.replace(/\W/g, "")), description: o.desc, sport: o.sport,
    startsAtMs: base + o.start, endsAtMs: base + o.end, featured: !!o.featured,
    creatorApproved: true, showPublished: true, occurrencePublished: true, rightsApproved: true, hidden: false,
    state: o.state ?? "scheduled", videoId: o.video, sourceRevision: 1,
    evidence: o.evidenceAge == null ? null : { occurrenceId: o.occ, videoId: o.video, sourceRevision: 1, observedAtMs: now - o.evidenceAge, source: "provider", status: o.evidenceStatus ?? "live" },
  };
}

const LATE = { occ: "ll-1", show: "s-late-line", slug: "sample-late-line", title: "Sample Late Line Show", creator: "c-one", host: "Sample Host One", sport: "nba",
  desc: "Fictional preview show. A host walks through tonight's late slate and takes questions from chat.", start: -40 * m, end: 80 * m, video: "VQTEST00001" };
const LATE_NEXT = { ...LATE, occ: "ll-2", start: 24 * h, end: 26 * h, video: "VQTEST00002" };
const FIGHT = { occ: "ft-1", show: "s-fight-talk", slug: "sample-fight-talk", title: "Sample Fight Talk", creator: "c-two", host: "Sample Host Two", sport: "ufc",
  desc: "Fictional preview show about this weekend's card.", start: 2 * h, end: 3 * h, video: "VQTEST00003" };
const FIGHT_CANCELED = { ...FIGHT, occ: "ft-0", start: -3 * h, end: -2 * h, video: "VQTEST00004", state: "canceled" };
const PREGAME = { occ: "pg-1", show: "s-pregame", slug: "sample-pregame-desk", title: "Sample Pregame Desk", creator: "c-four", host: "Sample Host Four", sport: "nhl",
  desc: null, start: -10 * m, end: 50 * m, video: "VQTEST00005" };
const LONG = { occ: "ln-1", show: "s-long-name", slug: "sample-long-name", title: "The Extremely Long Sample Show Name That Keeps Going Well Past Any Phone Width",
  creator: "c-three", host: "A Sample Host With A Rather Long Display Name", sport: "soccer", desc: null, start: 24 * m + 3 * h, end: 5 * h, video: "VQTEST00006" };

function rows(scenario: Scenario, now: number): Row[] {
  const live = (age: number | null, extra: object = {}) => row({ ...LATE, featured: true, evidenceAge: age, ...extra }, now);
  const rest = [row(LATE_NEXT, now), row(FIGHT, now), row(FIGHT_CANCELED, now), row(PREGAME, now), row(LONG, now)];
  switch (scenario) {
    case "upnext": return [row({ ...FIGHT, featured: true }, now), row(LATE_NEXT, now), row(LONG, now)];
    case "stale": return [live(40_000), ...rest];
    case "unavailable": return [live(2_000, { state: "unavailable" }), ...rest];
    case "empty": return [];
    case "expire": return [live(now - (FIXTURE_NOW - 22_000)), ...rest]; // observed once, 22 s before the page opened
    default: return [live(2_000), ...rest];
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A fixture server: directory loads and playback leases on a clock that starts at FIXTURE_NOW. */
export function fixtureServer(scenario: Scenario): { load: DirectoryLoad; leaseSource: LeaseSource; refreshMs: number } {
  const t0 = performance.now();
  const now = () => FIXTURE_NOW + Math.round(performance.now() - t0);
  let loads = 0, leases = 0;
  const load: DirectoryLoad = async () => {
    const n = ++loads;
    if (scenario === "error") return null;
    if (scenario === "malformed") {
      const d = projectLiveDirectory(rows("guide", now()), now())!;
      return { ...d, items: d.items.map((i, k) => (k === 0 ? { ...i, watchUrl: "https://example.com/not-youtube" } : i)) };
    }
    if (scenario === "late") {
      // Every second request is slow and would say LIVE; the others answer at once: unavailable.
      // With a 1 s refresh a newer request is always issued before a slow one answers.
      if (n % 2 === 0) { await wait(2_500); return projectLiveDirectory(rows("guide", now()), now()); }
      return projectLiveDirectory(rows("unavailable", now()), now());
    }
    return projectLiveDirectory(rows(scenario, now()), now());
  };
  const leaseSource: LeaseSource = async (request) => {
    const n = ++leases;
    if (scenario === "lapse" && n > 1) return new Promise(() => {}); // renewal never answers
    const at = now();
    const stopped = scenario === "stop" && n > 1;
    const receipt = { approved: true, stopped, occurrenceId: request.occurrenceId, videoId: request.videoId, sourceRevision: request.sourceRevision, checkedAtMs: at, validUntilMs: at + 15_000 };
    return projectDirectoryPlayerLease(rows(scenario === "stop" || scenario === "lapse" ? "guide" : scenario, at), at, request, receipt);
  };
  return { load, leaseSource, refreshMs: scenario === "late" ? 1_000 : scenario === "expire" ? 3_600_000 : 10_000 };
}

/** Owner-managed bounded broadcast receipt. No browser/query/user-supplied URL. */
type Env = Readonly<Record<string, string | undefined>>;
const DAY = 86400000;
export type ZoneLiveBroadcast = { videoId: string; startsAt: number; endsAt: number; checkedAt: number; serverClock?: true; revision?: number };
export type BroadcastPhase = "scheduled" | "window" | "hidden";
function timestamp(value: string | undefined) {
  if (!value || !value.endsWith("Z") || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) return NaN;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,19) === value.slice(0,19) ? date.getTime() : NaN;
}
export function youtubeVideoId(value: unknown): value is string {
  return typeof value === "string" && value.length === 11 && /^[A-Za-z0-9_-]{11}$/.test(value);
}
export function zoneBroadcastPhase(config: ZoneLiveBroadcast, now: number): BroadcastPhase {
  if (!Number.isFinite(now) || !youtubeVideoId(config.videoId) || !Number.isFinite(config.startsAt) || !Number.isFinite(config.endsAt) ||
      config.endsAt <= config.startsAt || config.endsAt - config.startsAt > 12 * 3600000 ||
      now < config.startsAt - DAY || now >= config.endsAt) return "hidden";
  return now < config.startsAt ? "scheduled" : "window";
}
export function currentZoneLiveBroadcast(env: Env, now = Date.now()): ZoneLiveBroadcast | null {
  if (env.VQ_COMBINED_STAGE_BUILD === "1" || env.VQ_ZONE_LIVE_ENABLED !== "1") return null;
  const videoId = env.VQ_ZONE_YOUTUBE_VIDEO_ID;
  if (!youtubeVideoId(videoId)) return null;
  const config = { videoId, startsAt: timestamp(env.VQ_ZONE_LIVE_START_AT), endsAt: timestamp(env.VQ_ZONE_LIVE_END_AT), checkedAt: now };
  return zoneBroadcastPhase(config, now) === "hidden" ? null : config;
}
export function zoneBroadcastLinks(videoId: string) {
  if (!youtubeVideoId(videoId)) return null;
  return {
    watch: "https://www.youtube.com/watch?v=" + videoId,
    embed: "https://www.youtube-nocookie.com/embed/" + videoId + "?playsinline=1",
  };
}

/** One-time source switch. Runtime mode never falls back to the old environment pilot. */
export function zoneLiveRuntimeEnabled(env: Env): boolean {
  return env.VQ_COMBINED_STAGE_BUILD !== "1" && env.VQ_ZONE_LIVE_RUNTIME_ENABLED === "1";
}
export function runtimeZoneLiveBroadcast(value: unknown): ZoneLiveBroadcast | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as Record<string,unknown>;
  const {video_id, revision, starts_at_ms, ends_at_ms, checked_at_ms}=data;
  if (!youtubeVideoId(video_id) || typeof revision !== "number" || !Number.isSafeInteger(revision) || revision<=0 || typeof starts_at_ms !== "number" || typeof ends_at_ms !== "number" || typeof checked_at_ms !== "number" ||
      ![starts_at_ms,ends_at_ms,checked_at_ms].every(Number.isSafeInteger)) return null;
  const config: ZoneLiveBroadcast={videoId:video_id,startsAt:starts_at_ms,endsAt:ends_at_ms,checkedAt:checked_at_ms,serverClock:true,revision};
  return zoneBroadcastPhase(config,checked_at_ms)==="hidden"?null:config;
}
export function scheduledZoneWindow(videoId: string, start: string, end: string, now = Date.now()) {
  const config = {videoId,startsAt:timestamp(start),endsAt:timestamp(end),checkedAt:now};
  return zoneBroadcastPhase(config,now)==="hidden"?null:config;
}

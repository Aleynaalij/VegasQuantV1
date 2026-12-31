/** Owner-managed bounded broadcast receipt. No browser/query/user-supplied URL. */
type Env = Readonly<Record<string, string | undefined>>;
const DAY = 86400000;
export type ZoneLiveBroadcast = { videoId: string; startsAt: number; endsAt: number; checkedAt: number };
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
    embed: "https://www.youtube-nocookie.com/embed/" + videoId + "?autoplay=1&playsinline=1",
  };
}

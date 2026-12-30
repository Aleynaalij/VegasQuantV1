import type { PodcastClip } from "@/components/home3/podcast-hero";

/** Release-only, non-public environment. Called by the server Home route, never by a client.
 * Only the approved public location is pinned; no credentials, receipts or assets are committed.
 * The owner may enable the exact two-clip playlist; expiry is a display guard, not storage revocation. */
type Env = Readonly<Record<string, string | undefined>>;
const clips = {
  // Headlines are the titles burned into each released clip's own frame.
  nba: { durationSec: 26.8, title: "Hazie Thoughts × High Codes · NBA", burnedInCaptions: true, headline: "Appreciate This Era", league: "NBA" },
  nfl: { durationSec: 18, title: "Hazie Thoughts × High Codes · NFL", burnedInCaptions: false, headline: "Do You Believe in Buffalo?", league: "NFL" },
} as const;
const ASSET_BASE = "https://uowearboulykfcwnuirn.supabase.co/storage/v1/object/public/vq-podcast/";
const filenames = {
  nba: ["hazie-nba-f4e4cc96", "hazie-nba-6e63b5a6"],
  nfl: ["hazie-nfl-b583cc41", "hazie-nfl-fe5ddaaa", "hazie-nfl-14da26c0"],
} as const;
const channel = "https://www.youtube.com/@HazieThoughts";
function exactTimestamp(value: string | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) return NaN;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,19) !== value.slice(0,19)) return NaN;
  return date.getTime();
}
/** The configured base is a vetted HTTPS public asset directory. Reject URL aliases,
 * credentials, queries, traversal, port and encoded path segments; files are exact
 * owner-selected paths under it, never arbitrary member/browser input. */
function approvedAsset(base: string | undefined, raw: string | undefined, ext: "mp4" | "vtt" | "jpg") {
  if (!base || !raw) return null;
  try {
    const dir = new URL(base), url = new URL(raw);
    const plain = /^\/[A-Za-z0-9/_-]*\/$/.test(dir.pathname) && !dir.pathname.includes("//");
    if (dir.protocol !== "https:" || url.protocol !== "https:" || dir.origin !== url.origin ||
      dir.port || dir.username || dir.password || dir.search || dir.hash ||
      url.port || url.username || url.password || url.search || url.hash ||
      !plain || dir.href !== base || url.href !== raw || !url.pathname.startsWith(dir.pathname)) return null;
    const filename = url.pathname.slice(dir.pathname.length);
    if (!new RegExp("^[A-Za-z0-9_-]+\\." + ext + "$").test(filename)) return null;
    return url.href;
  } catch { return null; }
}
export function currentHomePodcast(env: Env, now = Date.now()): PodcastClip | null {
  const key = env.VQ_HOME_PODCAST_ACTIVE;
  if (key !== "nba" && key !== "nfl") return null;
  const start = exactTimestamp(env.VQ_HOME_PODCAST_APPROVED_AT);
  const expiry = exactTimestamp(env.VQ_HOME_PODCAST_EXPIRES_AT);
  if (!Number.isFinite(now) || !Number.isFinite(start) || !Number.isFinite(expiry) ||
      start > now || expiry <= now || expiry <= start || expiry - start > 7 * 24 * 60 * 60 * 1000) return null;
  const prefix = key === "nba" ? "NBA" : "NFL";
  const base = env.VQ_HOME_PODCAST_ASSET_BASE;
  if (base !== ASSET_BASE) return null;
  const src = approvedAsset(base, env[`VQ_HOME_PODCAST_${prefix}_MEDIA`], "mp4");
  const basename = filenames[key].find(name => src === ASSET_BASE + name + ".mp4");
  if (!basename || !src) return null;
  const expected = ASSET_BASE + basename;
  const captionsRaw = env[`VQ_HOME_PODCAST_${prefix}_CAPTIONS`];
  const captions = approvedAsset(base, captionsRaw, "vtt");
  const posterRaw = env[`VQ_HOME_PODCAST_${prefix}_POSTER`];
  const poster = approvedAsset(base, posterRaw, "jpg");
  // The corrected NFL render has burned-in captions and an exact matching poster.
  // Keep the two prior versions usable for rollback without relaxing this asset gate.
  if (key === "nfl" && basename === "hazie-nfl-14da26c0" &&
      (env.VQ_HOME_PODCAST_NFL_BURNED_IN !== "1" || captionsRaw || poster !== expected + ".jpg")) return null;
  const meta = { ...clips[key], burnedInCaptions: clips[key].burnedInCaptions || (key === "nfl" && env.VQ_HOME_PODCAST_NFL_BURNED_IN === "1") };
  if (env.VQ_HOME_PODCAST_NBA_MEDIA && env.VQ_HOME_PODCAST_NBA_MEDIA === env.VQ_HOME_PODCAST_NFL_MEDIA) return null;
  // Captions may be omitted only for an independently verified burned-in asset.
  if (src !== expected + ".mp4" || (posterRaw && poster !== expected + ".jpg") || (captionsRaw && captions !== expected + ".vtt") || (!meta.burnedInCaptions && !captions)) return null;
  return { ...meta, src, ...(captions ? { captionsSrc: captions } : {}), ...(poster ? { poster } : {}),
    show: "High Codes", creatorName: "Hazie Thoughts", episodeHref: channel,
    episodeLinkLabel: "More from Hazie Thoughts" };
}

/** The same bounded receipt window applies to both clips. No automatic cycling,
 * no arbitrary list and no fall-through if the selected first clip is unavailable. */
export function currentHomePodcastList(env: Env, now = Date.now()): PodcastClip[] {
  const first = currentHomePodcast(env, now);
  if (!first) return [];
  if (env.VQ_HOME_PODCAST_PLAYLIST !== "1" || env.VQ_HOME_PODCAST_ACTIVE !== "nba") return [first];
  const second = currentHomePodcast({ ...env, VQ_HOME_PODCAST_ACTIVE: "nfl" }, now);
  return second ? [first, second] : [first];
}

/** Local device preference only. Policy fallback is never saved as a user choice. */
export type PodcastAudioPreference = "sound" | "muted";
export const PODCAST_AUDIO_KEY = "vq-home-podcast-audio-v1";
type Store = Pick<Storage, "getItem" | "setItem">;
export function readPodcastAudioPreference(storage: Store | null): PodcastAudioPreference {
 try { return storage?.getItem(PODCAST_AUDIO_KEY)==="muted" ? "muted" : "sound"; }
 catch { return "sound"; }
}
export function rememberPodcastAudioPreference(storage: Store | null, preference: PodcastAudioPreference) {
 try { storage?.setItem(PODCAST_AUDIO_KEY,preference); } catch { /* Device may block storage. */ }
}
type Playback = Pick<HTMLMediaElement,"muted"|"play">;
export type PodcastPlaybackResult = "playing" | "muted-fallback" | "blocked" | "cancelled";
/** One audible attempt when preferred; retry muted only for a real browser permission denial.
 * The caller supplies the live/visible/current-intent guard and owns pause/cleanup. No gesture simulation. */
export async function playPodcast(media: Playback, preference: PodcastAudioPreference, allowed:()=>boolean): Promise<PodcastPlaybackResult> {
 if(!allowed())return "cancelled";
 media.muted=preference==="muted";
 try {
  await media.play();
  return allowed()?"playing":"cancelled";
 }catch(error) {
  if(!allowed())return "cancelled";
  const policy=error && typeof error==="object" && "name" in error && error.name==="NotAllowedError";
  if(!policy || preference==="muted")return "blocked";
 }
 if(!allowed())return "cancelled";
 media.muted=true;
 try { await media.play(); return allowed()?"muted-fallback":"cancelled"; }
 catch { return allowed()?"blocked":"cancelled"; }
}

/** Home clip projection. Input must come from an independently approved server-side
 * source, never an arbitrary member post or client query. No clip is installed here.
 * No external media fetch, storage grant or publication is triggered by this helper. */
export type ApprovedPodcastClip = {
  id: string;
  title: string;
  creatorName: string;
  show: string;
  mediaSrc: string;
  captionsSrc: string;
  durationSeconds: number;
  fullEpisodeHref: string;
  approvedAt: string;
  expiresAt: string;
  rightsReceiptId: string;
  approved: true;
};
export type HomePodcastClip = Pick<ApprovedPodcastClip,
  "id" | "title" | "creatorName" | "show" | "mediaSrc" | "captionsSrc" | "durationSeconds" | "fullEpisodeHref"
> & { muted: true; autoplay: true; playsInline: true };
const object = (x: unknown): Record<string, unknown> =>
  x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : {};
const key = /^[a-z0-9][a-z0-9-]{0,63}$/;
const timestamp = (x: unknown) => typeof x === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(x)
  ? Date.parse(x) : NaN;
const text = (x: unknown, max: number): x is string =>
  typeof x === "string" && x.trim() === x && x.length > 0 && x.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(x);
/** Only the specific watch URL, not a channel, tracking link, embed or autoplay. */
export function podcastEpisodeLink(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const m = /^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})$/.exec(raw);
  return m ? raw : null;
}
export function approvedHomeClip(rows: unknown, now: number): HomePodcastClip | null {
  if (!Array.isArray(rows) || !Number.isFinite(now)) return null;
  const current = rows.map(object).filter(r =>
    r.approved === true && timestamp(r.approvedAt) <= now && timestamp(r.expiresAt) > now);
  // Ambiguous approvals fail closed; don't silently choose a different clip.
  if (current.length !== 1) return null;
  const r = current[0];
  if (!text(r.id,64) || !key.test(r.id) || !text(r.title,120) || !text(r.creatorName,80) ||
      !text(r.show,80) || !text(r.rightsReceiptId,128) || typeof r.durationSeconds !== "number" || !Number.isFinite(r.durationSeconds) ||
      r.durationSeconds <= 0 || r.durationSeconds > 600) return null;
  // A reserved same-origin path, to be separately configured after actual owner approval.
  // No public clip in this draft; this cannot load any arbitrary URL or secret token.
  const mediaSrc = `/media/podcast/${r.id}.mp4`;
  const captionsSrc = `/media/podcast/${r.id}.vtt`;
  const fullEpisodeHref = podcastEpisodeLink(r.fullEpisodeHref);
  if (r.mediaSrc !== mediaSrc || r.captionsSrc !== captionsSrc || !fullEpisodeHref) return null;
  return {id:r.id,title:r.title,creatorName:r.creatorName,show:r.show,mediaSrc,captionsSrc,durationSeconds:Number(r.durationSeconds),
    fullEpisodeHref,muted:true,autoplay:true,playsInline:true};
}
/** Deliberate no-clip default until an approved server source exists. */
export const currentHomePodcast = (): HomePodcastClip | null => null;

/** Exact Claude presentation prop; no approval receipt or arbitrary URL crosses the boundary. */
export type PodcastHeroProps = { src:string; captionsSrc:string; durationSec:number; title:string; creatorName:string; show:string; episodeHref:string; muted:true; autoplay:true; playsInline:true };
export function podcastHeroProps(clip:HomePodcastClip|null):PodcastHeroProps|null {
  return clip ? {src:clip.mediaSrc,captionsSrc:clip.captionsSrc,durationSec:clip.durationSeconds,title:clip.title,creatorName:clip.creatorName,show:clip.show,episodeHref:clip.fullEpisodeHref,muted:true,autoplay:true,playsInline:true} : null;
}

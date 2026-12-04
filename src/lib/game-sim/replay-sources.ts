import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { nflversePbpUrl } from "@/lib/game-sim/nflverse-replay";
import { hooprPbpUrl } from "@/lib/game-sim/nba-replay";

/**
 * The public season files the replays read (server only). Each is downloaded on first use and
 * kept in memory for a few hours; nothing is stored. Shared by the replay routes and the Replays
 * list so one download serves both inside the same server instance.
 */
export type SeasonFile = { bytes: Buffer; hash: string; retrieved_at: string; at: number; url: string };

function cache(url: (season: number) => string, hours: number) {
  const files = new Map<number, Promise<SeasonFile>>();
  async function download(season: number): Promise<SeasonFile> {
    const res = await fetch(url(season), { cache: "no-store", redirect: "follow" });
    if (!res.ok) throw new Error(`season file ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    return {
      bytes,
      hash: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
      retrieved_at: new Date().toISOString(),
      at: Date.now(),
      url: url(season),
    };
  }
  return async (season: number) => {
    const hit = files.get(season);
    if (hit) {
      const s = await hit.catch(() => null);
      if (s && Date.now() - s.at < hours * 3600_000) return s;
    }
    const p = download(season);
    files.set(season, p);
    p.catch(() => files.delete(season));
    return p;
  };
}

/** nflverse play-by-play, gzipped (~20 MB kept compressed). */
export const nflverseSeason = cache(nflversePbpUrl, 6);
/** hoopR / SportsDataverse NBA play-by-play (plain CSV). */
export const hooprSeason = cache(hooprPbpUrl, 3);

export const nflverseText = (f: SeasonFile) =>
  gunzipSync(f.bytes, { maxOutputLength: 400_000_000 }).toString("utf8");

import { createHash } from "node:crypto";
import { createGunzip } from "node:zlib";
import { StringDecoder } from "node:string_decoder";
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


/**
 * The header plus the lines `keep` accepts, read from a gzipped nflverse season without
 * decompressing it into one string. A full season unzips to well over 100 MB of text; holding that
 * (and a split copy of it) is what made the NFL Replays list fail on the server (audit, Dec 12:
 * "Replays couldn't be loaded" while NBA loaded). Here only the kept lines are held.
 */
export function nflverseLines(f: SeasonFile, keep: (line: string) => boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const gz = createGunzip();
    const text = new StringDecoder("utf8");
    const out: string[] = [];
    let header: string | null = null;
    let rest = "";
    const take = (line: string) => {
      if (header === null) header = line;
      else if (keep(line)) out.push(line);
    };
    gz.on("data", (chunk: Buffer) => {
      const lines = (rest + text.write(chunk)).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) take(line);
    });
    gz.on("end", () => {
      rest += text.end();
      if (rest) take(rest);
      resolve([header ?? "", ...out].join("\n"));
    });
    gz.on("error", reject);
    gz.end(f.bytes);
  });
}

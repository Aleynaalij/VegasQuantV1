import { createHash } from "node:crypto";
import { parseCsv } from "@/lib/nfl-weekly-cards";
import { replayAccess, replayHeaders } from "@/lib/replay-access-server";
import {
  convertHoopr,
  hooprGameLines,
  hooprPbpUrl,
  nbaSeason,
  parseNbaReplay,
  type HooprRow,
} from "@/lib/game-sim/nba-replay";

/**
 * One finished NBA game's replay from hoopR / SportsDataverse play-by-play (CC BY 4.0), for
 * members (REPLAY-003). Read-only: it downloads the public season file, keeps it in memory for a
 * few hours, and stores nothing. A game that isn't in the file yet, or whose plays don't add up to
 * the source's final, returns "missing" or "invalid", never a guess.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const HOURS = 3 * 3600_000;
type Season = { bytes: Buffer; hash: string; retrieved_at: string; at: number };
const seasons = new Map<number, Promise<Season>>();
const reply = (body: object, status = 200) => Response.json(body, { status, headers: replayHeaders });

async function download(season: number): Promise<Season> {
  const res = await fetch(hooprPbpUrl(season), { cache: "no-store", redirect: "follow" });
  if (!res.ok) throw new Error(`hoopR ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  return {
    bytes,
    hash: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
    retrieved_at: new Date().toISOString(),
    at: Date.now(),
  };
}

async function seasonFile(season: number) {
  const hit = seasons.get(season);
  if (hit) {
    const s = await hit.catch(() => null);
    if (s && Date.now() - s.at < HOURS) return s;
  }
  const p = download(season);
  seasons.set(season, p);
  p.catch(() => seasons.delete(season));
  return p;
}

export async function GET(req: Request) {
  const access = await replayAccess(req);
  if (!access.ok) return reply({ error: access.error }, access.status);

  const q = new URL(req.url).searchParams;
  const id = q.get("id") ?? "";
  const start = q.get("start") ?? "";
  if (!/^\d{6,12}$/.test(id) || start.length > 40) return reply({ error: "Bad game." }, 400);
  const season = nbaSeason(start);
  if (!season) return reply({ error: "Bad game." }, 400);

  let file: Season;
  try {
    file = await seasonFile(season);
  } catch {
    return reply({
      status: "missing",
      reasons: ["The hoopR play-by-play file couldn't be downloaded right now. Try again shortly."],
    });
  }
  const lines = hooprGameLines(file.bytes.toString("utf8"), id);
  if (!lines)
    return reply({
      status: "missing",
      reasons: ["hoopR hasn't published this game's play-by-play yet. It usually appears within a day or two of the game."],
    });
  const converted = convertHoopr({
    gameId: id,
    rows: parseCsv(lines) as unknown as HooprRow[],
    kickoff: start,
    source: { url: hooprPbpUrl(season), retrieved_at: file.retrieved_at, content_hash: file.hash },
  });
  if (!converted.ok) return reply({ status: "invalid", errors: converted.errors });
  const checked = parseNbaReplay(converted.file);
  if (!checked.ok) return reply({ status: "invalid", errors: checked.errors });
  return reply({ status: "ready", file: converted.file });
}

import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { replayAccess, replayHeaders } from "@/lib/replay-access-server";
import { NFL_ABBR, parseCsv } from "@/lib/nfl-weekly-cards";
import { parseReplay } from "@/lib/game-sim/historical-replay";
import {
  convertNflverse,
  gameLines,
  nflverseKey,
  nflversePbpUrl,
  nflverseRosterUrl,
  rosterFor,
  type PbpRow,
} from "@/lib/game-sim/nflverse-replay";

/**
 * One finished NFL game's replay from nflverse play-by-play (REPLAY-002), for members (owner,
 * 2026-12-04), credited on screen. Read-only: it downloads the public season file, keeps it in
 * memory for a few hours, and stores nothing. A game that isn't in the file yet, or whose plays
 * don't add up to the source's final score, returns "missing" or "invalid" — never a guess.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TEAM = /^[A-Za-z0-9 .'-]{2,40}$/;
const HOURS = 6 * 3600_000;
// The compressed file (~20 MB) is kept, not the ~100 MB of text; each lookup unzips it.
type Season = { bytes: Buffer; hash: string; retrieved_at: string; at: number };
const seasons = new Map<number, Promise<Season>>();
const rosters = new Map<number, { rows: PbpRow[]; at: number }>();

/** The season roster for jersey numbers. Optional: without it the replay still plays, unnumbered. */
async function rosterRows(season: number) {
  const hit = rosters.get(season);
  if (hit && Date.now() - hit.at < HOURS) return hit.rows;
  try {
    const res = await fetch(nflverseRosterUrl(season), { cache: "no-store", redirect: "follow" });
    if (!res.ok) return [];
    const rows = parseCsv(await res.text()) as unknown as PbpRow[];
    rosters.set(season, { rows, at: Date.now() });
    return rows;
  } catch {
    return [];
  }
}

const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers: replayHeaders });

async function download(season: number): Promise<Season> {
  const res = await fetch(nflversePbpUrl(season), { cache: "no-store", redirect: "follow" });
  if (!res.ok) throw new Error(`nflverse ${res.status}`);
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
  const away = q.get("away") ?? "";
  const home = q.get("home") ?? "";
  const start = q.get("start") ?? "";
  if (!TEAM.test(away) || !TEAM.test(home) || start.length > 40)
    return reply({ error: "Bad game." }, 400);
  const key = nflverseKey(NFL_ABBR, { away, home, start });
  if (!key) return reply({ status: "missing", reasons: ["This game's teams or date aren't recognized as an NFL game."] });

  let file: Season;
  try {
    file = await seasonFile(key.season);
  } catch {
    return reply({ status: "missing", reasons: ["The nflverse play-by-play file couldn't be downloaded right now. Try again shortly."] });
  }
  const lines = gameLines(
    gunzipSync(file.bytes, { maxOutputLength: 400_000_000 }).toString("utf8"),
    key,
  );
  if (!lines)
    return reply({
      status: "missing",
      reasons: ["nflverse hasn't published this game's play-by-play yet. It usually appears the morning after the game."],
    });
  const rows = parseCsv(lines) as unknown as PbpRow[];
  const gameId = rows[0]?.game_id ?? "";
  const converted = convertNflverse({
    gameId,
    rows,
    kickoff: start,
    teams: {
      home: { id: key.home, abbr: key.home, name: home },
      away: { id: key.away, abbr: key.away, name: away },
    },
    source: { url: nflversePbpUrl(key.season), retrieved_at: file.retrieved_at, content_hash: file.hash },
  });
  if (!converted.ok) return reply({ status: "invalid", errors: converted.errors });
  converted.file.roster = rosterFor(await rosterRows(key.season), converted.file.events);
  const checked = parseReplay(converted.file);
  if (!checked.ok) return reply({ status: "invalid", errors: checked.errors });
  return reply({ status: "ready", file: converted.file });
}

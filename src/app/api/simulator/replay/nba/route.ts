import { hooprSeason, type SeasonFile } from "@/lib/game-sim/replay-sources";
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

const reply = (body: object, status = 200) => Response.json(body, { status, headers: replayHeaders });

export async function GET(req: Request) {
  const access = await replayAccess(req);
  if (!access.ok) return reply({ error: access.error }, access.status);

  const q = new URL(req.url).searchParams;
  const id = q.get("id") ?? "";
  const start = q.get("start") ?? "";
  if (!/^\d{6,12}$/.test(id) || start.length > 40) return reply({ error: "Bad game." }, 400);
  const season = nbaSeason(start);
  if (!season) return reply({ error: "Bad game." }, 400);

  let file: SeasonFile;
  try {
    file = await hooprSeason(season);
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

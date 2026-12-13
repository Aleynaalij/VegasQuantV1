import { replayAccess, replayHeaders } from "@/lib/replay-access-server";
import { HOOPR, nbaSeason } from "@/lib/game-sim/nba-replay";
import { NFLVERSE } from "@/lib/game-sim/nflverse-replay";
import { hooprIndex, nflverseIndex, type ReplayGame } from "@/lib/game-sim/replay-index";
import { hooprSeason, nflverseLines, nflverseSeason, type SeasonFile } from "@/lib/game-sim/replay-sources";

/**
 * The Replays list (REPLAY-004), for members: recent finished NFL or NBA games, read from the
 * same public season files the replays play from, so every listed game can be replayed.
 * Read-only; nothing is stored.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const LIMIT = 60;
const reply = (body: object, status = 200) => Response.json(body, { status, headers: replayHeaders });

type Index = { games: ReplayGame[]; file: SeasonFile };
// The list is rebuilt only when the season file it came from is replaced.
const built = new Map<string, Index>();

async function index(sport: "nfl" | "nba", season: number): Promise<Index> {
  const file = sport === "nfl" ? await nflverseSeason(season) : await hooprSeason(season);
  const key = `${sport}:${season}`;
  const hit = built.get(key);
  if (hit && hit.file === file) return hit;
  const games =
    sport === "nfl"
      ? nflverseIndex(await nflverseLines(file, (line) => line.includes("END GAME")))
      : hooprIndex(file.bytes.toString("utf8"));
  const out = { games, file };
  built.set(key, out);
  return out;
}

/** The season in play now, then the one before (early in a season the new file may be empty). */
function seasons(sport: "nfl" | "nba", now = new Date()) {
  if (sport === "nba") {
    const s = nbaSeason(now)!;
    return [s, s - 1];
  }
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit" })
    .format(now)
    .split("-")
    .map(Number);
  const s = m <= 2 ? y - 1 : y;
  return [s, s - 1];
}

export async function GET(req: Request) {
  try {
    return await list(req);
  } catch {
    // Always answer in JSON, so the page can say what happened instead of a bare failure.
    return reply({ status: "missing", reasons: ["Replays couldn't be loaded right now. Try again shortly."] }, 503);
  }
}

async function list(req: Request) {
  const access = await replayAccess(req);
  if (!access.ok) return reply({ error: access.error }, access.status);
  const sport = new URL(req.url).searchParams.get("sport");
  if (sport !== "nfl" && sport !== "nba") return reply({ error: "Pick NFL or NBA." }, 400);

  for (const season of seasons(sport)) {
    let found: Index;
    try {
      found = await index(sport, season);
    } catch {
      continue;
    }
    if (!found.games.length) continue;
    const credit = sport === "nfl" ? NFLVERSE : HOOPR;
    return reply({
      status: "ready",
      season,
      games: found.games.slice(0, LIMIT),
      source: {
        provider: credit.provider,
        license: credit.license,
        url: found.file.url,
        retrieved_at: found.file.retrieved_at,
      },
    });
  }
  return reply({
    status: "missing",
    reasons: [
      sport === "nfl"
        ? "The nflverse play-by-play file couldn't be read right now. Try again shortly."
        : "The hoopR play-by-play file couldn't be read right now. Try again shortly.",
    ],
  });
}

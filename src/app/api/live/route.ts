import { NextResponse } from "next/server";
import { isScoreSport } from "@/lib/live-scores";
import { fetchNflWeekFinals, nflWeekScoreWindow } from "@/lib/nfl-week-scores";
import { fetchLiveGames } from "@/lib/live-fetch";

export const runtime = "nodejs";

/**
 * Live scores for one sport: ESPN's public scoreboard for yesterday and today (ET), cached 20
 * seconds so every visitor shares one upstream read. Scores only; no member data.
 */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const sport = params.get("sport");
  const weekly = params.get("scope") === "week";
  if (weekly && sport !== "nfl")
    return NextResponse.json({ error: "Unknown scope" }, { status: 400 });
  if (!isScoreSport(sport))
    return NextResponse.json({ error: "Unknown sport" }, { status: 400 });
  // UI checks run against synthetic data; real live games would make them depend on the clock.
  if (process.env.LIVE_SCORES_DISABLED === "1")
    return NextResponse.json({ sport, games: [], disabled: true });
  try {
    const now = Date.now();
    const coverage = weekly ? await fetchNflWeekFinals(now) : null;
    const games = coverage ? coverage.games : await fetchLiveGames(sport);
    return NextResponse.json(
      {
        sport,
        games,
        ...(weekly
          ? { scope: "week", weekStart: nflWeekScoreWindow(now).from, holds: coverage?.holds }
          : {}),
        retrievedAt: new Date().toISOString(),
        source: "ESPN",
      },
      {
        headers: {
          "Cache-Control": weekly
            ? "public, s-maxage=60, stale-while-revalidate=60"
            : "public, s-maxage=20, stale-while-revalidate=40",
        },
      },
    );
  } catch {
    return NextResponse.json(
      { sport, games: [], unavailable: true },
      { status: 503 },
    );
  }
}


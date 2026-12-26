import { NextResponse } from "next/server";
import { isLiveSport } from "@/lib/live-scores";
import { fetchGameSummary } from "@/lib/live-fetch";

export const runtime = "nodejs";

/**
 * One game, live, for the game hub: score, clock, period scores, team stats, box score and the
 * latest plays (ESPN summary). By ESPN id, or by teams and start for slates without one. Public
 * box-score numbers only; cached 15 seconds for everyone.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const sport = q.get("sport");
  const id = q.get("id");
  const away = q.get("away"),
    home = q.get("home"),
    start = q.get("start");
  if (
    !isLiveSport(sport) ||
    (id && !/^\d{1,15}$/.test(id)) ||
    (!id && !(away && home && start))
  )
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  if (
    [away, home].some((t) => t && t.length > 80) ||
    (start && Number.isNaN(Date.parse(start)))
  )
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  // UI checks run against synthetic data (see /api/live).
  if (process.env.LIVE_SCORES_DISABLED === "1")
    return NextResponse.json({ summary: null, disabled: true });
  try {
    const summary = await fetchGameSummary(sport, { id, away, home, start });
    return NextResponse.json(
      { summary, retrievedAt: new Date().toISOString(), source: "ESPN" },
      {
        headers: {
          "Cache-Control": "public, s-maxage=15, stale-while-revalidate=30",
        },
      },
    );
  } catch {
    return NextResponse.json(
      { summary: null, unavailable: true },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}

import { NextResponse } from "next/server";
import { parseLineups } from "@/lib/soccer-lineups";
import { soccerLeague } from "@/lib/soccer-match";

// Lineups for one match of any listed competition (default Premier League) from ESPN's public summary. Cached a minute at the edge so
// every visitor shares one upstream read; clubs post the XI about an hour before kickoff.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const event = q.get("event") ?? "";
  const league = soccerLeague(q.get("league") ?? "eng.1");
  if (!/^\d{6,12}$/.test(event) || !league)
    return NextResponse.json({ error: "Bad event" }, { status: 400 });
  try {
    const r = await fetch(
      `https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/summary?event=${event}`,
      { next: { revalidate: 60 }, signal: AbortSignal.timeout(8000) },
    );
    if (!r.ok) throw new Error("unavailable");
    const body = parseLineups(await r.json(), new Date().toISOString());
    return NextResponse.json(
      { ...body, source: "ESPN" },
      {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=60",
        },
      },
    );
  } catch {
    return NextResponse.json({ error: "Lineups unavailable" }, { status: 503 });
  }
}

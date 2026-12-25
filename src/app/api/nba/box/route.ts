import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { boxTeams, readNbaBox, validBoxTeam } from "@/lib/nba-box";

// Season box scores for tonight's NBA teams, shared by every visitor through the edge cache, so the
// database serves one read every few minutes instead of one per page view (outage, Dec 25). It reads
// with the publishable key, exactly what a signed-out visitor's browser could read itself.
export async function GET(req: Request) {
  const teams = boxTeams(new URL(req.url).searchParams.getAll("team"));
  if (!teams.length || teams.length > 30 || !teams.every(validBoxTeam))
    return NextResponse.json({ error: "Bad teams" }, { status: 400 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  try {
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const body = await readNbaBox(client, teams);
    return NextResponse.json(body, {
      headers: {
        // Finished games change rarely; five minutes fresh, then served stale while one refresh runs.
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=900",
      },
    });
  } catch {
    return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  }
}

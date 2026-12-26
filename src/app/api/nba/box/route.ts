import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { boxTeams, readNbaBox, validBoxTeam, type NbaBox } from "@/lib/nba-box";
import { publishableKey, supabaseUrl } from "@/lib/supabase";

// Season box scores for tonight's NBA teams, shared by every visitor through the edge cache, so the
// database serves one read every few minutes instead of one per page view (outage, Dec 25). It reads
// with the publishable key, exactly what a signed-out visitor's browser could read itself.
/** Longest one origin read may run before it is abandoned (the edge keeps serving stale meanwhile). */
const ORIGIN_DEADLINE_MS = 20000;

// Concurrent cache misses for the same slate on one instance share a single database read.
const inflight = new Map<string, Promise<NbaBox>>();

function readOnce(teams: string[]): Promise<NbaBox> {
  const key = teams.join("|");
  const running = inflight.get(key);
  if (running) return running;
  const client = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const read = readNbaBox(client, teams, AbortSignal.timeout(ORIGIN_DEADLINE_MS)).finally(() =>
    inflight.delete(key),
  );
  inflight.set(key, read);
  return read;
}

export async function GET(req: Request) {
  const teams = boxTeams(new URL(req.url).searchParams.getAll("team"));
  if (!teams.length || teams.length > 30 || !teams.every(validBoxTeam))
    return NextResponse.json({ error: "Bad teams" }, { status: 400 });
  // Combined staging reads through its own server identity; its pages keep their direct path.
  if (process.env.VQ_COMBINED_STAGE_BUILD === "1")
    return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  try {
    // The site's own public URL and key (production sets no env vars and uses these defaults).
    const body = await readOnce(teams);
    return NextResponse.json(body, {
      headers: {
        // Finished games change rarely; five minutes fresh, then served stale while one refresh runs.
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=900",
      },
    });
  } catch (error) {
    console.error("nba box read failed", error);
    return NextResponse.json(
      { error: "Unavailable" },
      // Errors are never cached as data; the edge keeps any stale copy it already holds.
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}

/**
 * Zone NFL stats (Mike, Dec 29), daily by cron with the feed token. Downloads nflverse's weekly
 * player stats for the current NFL season (stats_player_week_<season>.csv, CC-BY 4.0, the file the
 * NFL desk already reads), keeps skill players and the four This or That stats, and upserts them
 * into a private table in batches of 1,000. One request per run. Every fetch is recorded first as a
 * receipt (source URL, final URL, HTTP status, byte count, SHA-256 of the file, fetch start time),
 * each stored row points at the receipt it came from, and the run closes the receipt with the stored
 * row count, which the database verifies. A failed fetch leaves a receipt and imports nothing.
 */
import { createClient } from "@supabase/supabase-js";
import { nflWeekRows } from "../../../src/lib/zone-nfl-stats.ts";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
const BATCH = 1000;

async function rpc(name: string, args?: Record<string, unknown>) {
  const r = await db.rpc(name, args);
  if (r.error) throw Error(r.error.message);
  return r.data;
}
async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
/** The NFL season a date belongs to: September through February belongs to the year it started. */
function season(now = new Date()) {
  return now.getUTCMonth() < 6 ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
}

Deno.serve(async (req: Request) => {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!token || (await rpc("feed_authorize", { p_digest: await sha256(token) })) !== true)
    return new Response("Unauthorized", { status: 401 });
  const out = { season: season(), rows: 0, stored: 0, weeks: 0, stopped: "" };
  try {
    const url = `https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_${out.season}.csv`;
    const requested_at = new Date().toISOString();
    const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
    const text = r.ok ? await r.text() : "";
    const receipt = Number(await rpc("zone_nfl_stats_receipt", { p_receipt: {
      season: out.season, requested_at, source_url: url, final_url: r.url || url, http_status: r.status,
      bytes: new TextEncoder().encode(text).length, sha256: r.ok ? await sha256(text) : null,
    } }));
    if (!r.ok) throw Error(`nflverse ${r.status}`);
    const rows = nflWeekRows(text).filter((x) => x.season === out.season);
    out.rows = rows.length;
    out.weeks = new Set(rows.map((x) => `${x.season_type}${x.week}`)).size;
    if (!rows.length) throw Error("nflverse file had no usable rows");
    for (let i = 0; i < rows.length; i += BATCH)
      out.stored += Number(await rpc("zone_nfl_stats_import", { p_rows: rows.slice(i, i + BATCH), p_receipt: receipt })) || 0;
    // Close the batch: the database checks the stored count; until then nothing from this fetch counts.
    await rpc("zone_nfl_stats_complete", { p_receipt: receipt, p_rows: out.stored });
  } catch (e) {
    out.stopped = e instanceof Error ? e.message : "failed";
  }
  return Response.json(out);
});

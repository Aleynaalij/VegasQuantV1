import { NextResponse } from "next/server";
import { publishableKey, supabaseUrl } from "@/lib/supabase";

// Liveness for an external uptime monitor (LAUNCH-HARDENING-02). The in-database health check cannot
// alert when the database is down, and GitHub's schedules here run hours late, so an outside monitor
// polls this page. 200 means the site served this request AND the database returned a real row through
// the public path a signed-out visitor uses. It says nothing about member features, feeds or billing.
// Any failure is a 503 with a short reason; a monitor that gets no answer at all reports the site down.

const DEADLINE_MS = 5000;
// Repeated polls within a few seconds share one database read, so this page cannot add real load.
const REUSE_MS = 10000;
let last: { at: number; result: Promise<Check> } | null = null;

type Check = { ok: true } | { ok: false; reason: string };

async function checkDatabase(): Promise<Check> {
  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/sports_games?select=updated_at&order=updated_at.desc&limit=1`,
      { headers: { apikey: publishableKey }, signal: AbortSignal.timeout(DEADLINE_MS), cache: "no-store" },
    );
    if (!res.ok) return { ok: false, reason: `database answered ${res.status}` };
    const rows: unknown = await res.json().catch(() => null);
    // A 200 with no row is not proof the database is serving data.
    if (!Array.isArray(rows) || rows.length !== 1 || typeof rows[0]?.updated_at !== "string")
      return { ok: false, reason: "database returned no row" };
    return { ok: true };
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return { ok: false, reason: timedOut ? "database timed out" : "database unreachable" };
  }
}

export async function GET() {
  const now = Date.now();
  if (!last || now - last.at >= REUSE_MS) last = { at: now, result: checkDatabase() };
  const check = await last.result;
  const headers = { "Cache-Control": "no-store" };
  if (check.ok)
    return NextResponse.json({ status: "ok", site: "ok", database: "ok", checked_at: new Date(last.at).toISOString() }, { headers });
  console.error("health check failed", check.reason);
  return NextResponse.json(
    { status: "down", site: "ok", database: "down", reason: check.reason, checked_at: new Date(last.at).toISOString() },
    { status: 503, headers },
  );
}

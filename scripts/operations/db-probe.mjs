// Outside-the-database liveness probe (LAUNCH-HARDENING-01). Runs from GitHub Actions every 10 minutes.
// The in-database feed health check cannot alert when the database itself is down (Dec 25 outage), so
// this checks from outside: the site answers, and the database returns a real row through the same
// public path a signed-out visitor uses. Any failure exits non-zero, which fails the scheduled run and
// makes GitHub notify the workflow's owner. Two tiny reads per run; no writes, no secrets.

const SITE = process.env.PROBE_SITE || "https://vegasquant.app";
const DB = process.env.PROBE_DB || "https://uowearboulykfcwnuirn.supabase.co";
// The site's public publishable key (also shipped to every browser; see src/lib/supabase.ts).
const KEY = process.env.PROBE_KEY || "sb_publishable_O6zAOHpbYpSg4UF3qJkZvA_2QqzIuvP";
const TIMEOUT_MS = Number(process.env.PROBE_TIMEOUT_MS || 10000);

/** One probe: resolves to a short description, or throws with why it failed. */
export async function probe(fetchImpl = fetch) {
  const t0 = Date.now();
  const site = await fetchImpl(SITE + "/", { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "follow" });
  if (!site.ok) throw new Error(`site answered ${site.status}`);

  const db = await fetchImpl(`${DB}/rest/v1/sports_games?select=updated_at&order=updated_at.desc&limit=1`, {
    headers: { apikey: KEY },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!db.ok) throw new Error(`database answered ${db.status}`);
  let rows;
  try {
    rows = await db.json();
  } catch {
    throw new Error("database answer was not JSON");
  }
  // A 200 with no row is not proof the database is serving data.
  if (!Array.isArray(rows) || rows.length !== 1 || typeof rows[0]?.updated_at !== "string")
    throw new Error("database returned no row");
  return `ok: site ${site.status}, database row ${rows[0].updated_at}, ${Date.now() - t0} ms`;
}

async function main() {
  // One retry after 30 s, so a single dropped request does not page anyone.
  for (let attempt = 1; ; attempt++) {
    try {
      console.log(await probe());
      return;
    } catch (error) {
      console.error(`attempt ${attempt} failed: ${error instanceof Error ? error.message : error}`);
      if (attempt >= 2) process.exit(1);
      await new Promise((r) => setTimeout(r, 30000));
    }
  }
}

if (process.argv[1]?.endsWith("db-probe.mjs")) main();

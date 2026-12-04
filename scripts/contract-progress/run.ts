/**
 * Nightly: write progress snapshots for tracked NFL incentives from nflverse weekly player stats.
 * Connects as contract_progress_writer (supabase/migrations/20261203214117_contract_progress_writer.sql),
 * which can read the few columns it needs and insert nflverse progress, and nothing else: no
 * publishing, no edits, no other tables. Never the service role (Elo, #340).
 * The repo is public: prints counts only, never names, ids, values or the connection string.
 *   CONTRACT_PROGRESS_DATABASE_URL=... npx tsx scripts/contract-progress/run.ts [--season=YYYY] [--dry-run]
 * Optional CONTRACT_PROGRESS_DATABASE_CA: the project's CA certificate (PEM), to verify the server.
 */
import { Client } from "pg";
import { parseCsv } from "../../src/lib/nfl-weekly-cards";
import {
  NFL_STAT_FIELDS,
  RECONCILED_MEASURES,
  nflSeasonOf,
  reconcileNfl,
  unchanged,
  type TrackedIncentive,
} from "../../src/lib/contract-progress";
import { INSERT_SQL, LATEST_SQL, TRACKED_SQL } from "./sql";

type Row = {
  id: string;
  season: number;
  category: string;
  measure: TrackedIncentive["measure"];
  threshold: string | null;
  team: string;
  league_player_id: string;
};
type Last = { incentive_id: string; stat_value: string; games_played: number; games_remaining: number };

async function main() {
  const dry = process.argv.includes("--dry-run");
  const arg = process.argv.find((a) => a.startsWith("--season="))?.split("=")[1];
  const season = arg ? Number(arg) : nflSeasonOf(new Date());
  if (!Number.isInteger(season) || season < 2000 || season > 2100) throw new Error("Invalid --season");
  const raw = process.env.CONTRACT_PROGRESS_DATABASE_URL;
  if (!raw) {
    console.log("CONTRACT_PROGRESS_DATABASE_URL is not configured; nothing to do.");
    return;
  }
  // TLS always. The ssl settings below decide verification, so any sslmode in the URL is dropped.
  const url = new URL(raw);
  for (const k of ["sslmode", "sslrootcert", "sslcert", "sslkey", "ssl"]) url.searchParams.delete(k);
  const ca = process.env.CONTRACT_PROGRESS_DATABASE_CA;
  if (!ca) console.log("Note: CONTRACT_PROGRESS_DATABASE_CA is not set; the connection is encrypted but the server certificate is not verified.");
  const db = new Client({
    connectionString: url.toString(),
    ssl: ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false },
    application_name: "contract-progress",
    statement_timeout: 60000,
  });
  await db.connect();
  try {
    const who = await db.query<{ u: string }>("select current_user as u");
    if (who.rows[0]?.u !== "contract_progress_writer")
      throw new Error("Refusing to run: connect as contract_progress_writer, not another role.");

    const found = await db.query<Row>(TRACKED_SQL, [season, Object.keys(NFL_STAT_FIELDS), RECONCILED_MEASURES]);
    const tracked: TrackedIncentive[] = found.rows.map((r) => ({
      id: r.id,
      season: Number(r.season),
      category: r.category,
      measure: r.measure,
      threshold: r.threshold == null ? null : Number(r.threshold),
      gsisId: r.league_player_id,
      team: r.team,
    }));
    if (!tracked.length) {
      console.log(`Season ${season}: 0 tracked NFL incentives; nothing to do.`);
      return;
    }
    const res = await fetch(
      `https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_${season}.csv`,
    );
    if (!res.ok) throw new Error(`nflverse ${season}: HTTP ${res.status}`);
    const rows = parseCsv(await res.text());
    const asOf = new Date(Math.floor(Date.now() / 60000) * 60000);
    const { snapshots, skipped, unidentified } = reconcileNfl(tracked, rows, season, asOf);

    // Only write a snapshot when something moved since the latest one.
    const latest = new Map<string, Last>();
    if (snapshots.length) {
      const last = await db.query<Last>(LATEST_SQL, [snapshots.map((s) => s.incentive_id)]);
      for (const r of last.rows) latest.set(r.incentive_id, r);
    }
    const fresh = snapshots.filter((s) => !unchanged(latest.get(s.incentive_id), s));

    const reasons = skipped.reduce<Record<string, number>>((m, s) => ((m[s.reason] = (m[s.reason] ?? 0) + 1), m), {});
    console.log(
      `Season ${season}: ${tracked.length} tracked, ${snapshots.length} reconciled, ${fresh.length} changed, ${skipped.length} skipped${
        skipped.length ? ` ${JSON.stringify(reasons)}` : ""
      }; ${unidentified} unidentified stat rows left out.`,
    );
    if (dry || !fresh.length) return console.log(dry ? "Dry run: nothing written." : "Nothing to write.");
    await db.query(INSERT_SQL, [JSON.stringify(fresh)]);
    console.log(`Wrote ${fresh.length} snapshots.`);
  } finally {
    await db.end();
  }
}

main().catch((e) => {
  // A pg error message can quote a value; print only its class and code.
  const code = (e as { code?: string })?.code;
  console.error(code ? `Database error ${code}` : e instanceof Error ? e.message : "Failed");
  process.exit(1);
});

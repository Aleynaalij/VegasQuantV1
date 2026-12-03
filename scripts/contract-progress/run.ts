/**
 * Nightly: write progress snapshots for tracked NFL incentives from nflverse weekly player stats.
 * Runs as the service role, which can add progress but never publish (the registry guard requires an
 * admin). The repo is public: prints counts only, never names, ids or values.
 *   npx tsx scripts/contract-progress/run.ts [--season=YYYY] [--dry-run]
 */
import { createClient } from "@supabase/supabase-js";
import { parseCsv } from "../../src/lib/nfl-weekly-cards";
import {
  NFL_STAT_FIELDS,
  RECONCILED_MEASURES,
  nflSeasonOf,
  reconcileNfl,
  unchanged,
  type TrackedIncentive,
} from "../../src/lib/contract-progress";

type Row = {
  id: string;
  season: number;
  category: string;
  measure: TrackedIncentive["measure"];
  threshold: number | string | null;
  contracts: { team: string; contract_players: { league_player_id: string } };
};

async function main() {
  const dry = process.argv.includes("--dry-run");
  const arg = process.argv.find((a) => a.startsWith("--season="))?.split("=")[1];
  const season = arg ? Number(arg) : nflSeasonOf(new Date());
  if (!Number.isInteger(season) || season < 2000 || season > 2100) throw new Error("Invalid --season");
  const url = process.env.SUPABASE_URL,
    key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.log("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not configured; nothing to do.");
    return;
  }
  const db = createClient(url, key, { auth: { persistSession: false } });
  const q = await db
    .from("contract_incentives")
    .select(
      "id,season,category,measure,threshold,contracts!inner(team,status,contract_players!inner(league,league_player_id))",
    )
    .eq("season", season)
    .eq("incentive_status", "active")
    .in("category", Object.keys(NFL_STAT_FIELDS))
    .in("measure", RECONCILED_MEASURES)
    .eq("contracts.status", "active")
    .eq("contracts.contract_players.league", "nfl");
  if (q.error) throw new Error(`incentives: ${q.error.message}`);
  const tracked: TrackedIncentive[] = ((q.data ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    season: r.season,
    category: r.category,
    measure: r.measure,
    threshold: r.threshold == null ? null : Number(r.threshold),
    gsisId: r.contracts.contract_players.league_player_id,
    team: r.contracts.team,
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
  const { snapshots, skipped } = reconcileNfl(tracked, rows, season, asOf);

  // Only write a snapshot when something moved since the latest one.
  const prev = await db
    .from("contract_incentive_progress")
    .select("incentive_id,stat_value,games_played,games_remaining,as_of")
    .in(
      "incentive_id",
      snapshots.map((s) => s.incentive_id),
    )
    .order("as_of", { ascending: false });
  if (prev.error) throw new Error(`progress: ${prev.error.message}`);
  const latest = new Map<string, { stat_value: number; games_played: number; games_remaining: number }>();
  for (const p of prev.data ?? []) if (!latest.has(p.incentive_id)) latest.set(p.incentive_id, p);
  const fresh = snapshots.filter((s) => !unchanged(latest.get(s.incentive_id), s));

  const reasons = skipped.reduce<Record<string, number>>((m, s) => ((m[s.reason] = (m[s.reason] ?? 0) + 1), m), {});
  console.log(
    `Season ${season}: ${tracked.length} tracked, ${snapshots.length} reconciled, ${fresh.length} changed, ${skipped.length} skipped${
      skipped.length ? ` ${JSON.stringify(reasons)}` : ""
    }.`,
  );
  if (dry || !fresh.length) return console.log(dry ? "Dry run: nothing written." : "Nothing to write.");
  const ins = await db.from("contract_incentive_progress").insert(fresh);
  if (ins.error) throw new Error(`insert: ${ins.error.message}`);
  console.log(`Wrote ${fresh.length} snapshots.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

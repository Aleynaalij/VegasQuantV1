// No URL, database handle or credentials accepted. Only disposable PostgreSQL.
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  gamesFromScoreboard,
  mergeScoreboards,
} from "../../supabase/functions/nba-sync/normalize";
import { inventory, type Fetch, type Receipt, type Stored } from "./inventory";

export async function openInventoryLab() {
  const db = new PGlite({
    startParams: [
      ...PGlite.defaultStartParams,
      "-c",
      "track_commit_timestamp=on",
    ],
  });
  const sql = (name: string) =>
    readFileSync("supabase/migrations/" + name + ".sql", "utf8");
  const base = sql("20261018060000_nba_source_feed");
  const ingest = sql("20261127230000_nba_tbd_placeholders");
  // Load just the two table definitions and the reviewed ingest function.
  // Never run the source migration's scheduler, role or network setup.
  await db.exec(`
 set time zone 'UTC';
 create schema private;
 ${base.match(/create table public.nba_games\([\s\S]*?\n\);/)![0]}
 ${base.match(/create table public.nba_observations\([\s\S]*?\n\);/)![0]}
 create table public.feed_runs(id uuid primary key default gen_random_uuid(),provider text,status text,details jsonb,created_at timestamptz default now());
 ${ingest.slice(ingest.indexOf("create or replace function private.ingest_nba"))}
 create table images(fetch_id uuid primary key,run_id uuid references feed_runs,slate date,fixtures jsonb);
 create table commits(run_id uuid primary key references feed_runs, committed_at timestamptz);
 `);

  async function record(fetches: Fetch[]) {
    if (!fetches.length) throw Error("Empty run");
    const token = randomUUID();
    const receipts = fetches.map(inventory);
    // mergeScoreboards keeps only the last event per ID, even across days.
    // An overlapping response can mask a drop behind an old database row.
    const counts = new Map<string, number>();
    for (const { board } of fetches) {
      const events = (board as { events?: unknown[] } | null)?.events;
      if (!Array.isArray(events)) continue;
      for (const item of events) {
        const id = (item as { id?: string } | null)?.id;
        if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    for (const receipt of receipts) {
      if (receipt.ids.some((id) => counts.get(id) !== 1))
        receipt.incomplete = true;
    }
    // Normalize independently of inventory. A rejected batch still leaves a
    // failed feed run with the original fetch receipts, never a partial upsert.
    const details = { token, receipts };
    const runId = await db.transaction(async (tx) => {
      await tx.exec("savepoint batch");
      try {
        const boards = fetches.map(
          (f) => f.board as Parameters<typeof mergeScoreboards>[0][number],
        );
        const games = gamesFromScoreboard(mergeScoreboards(boards));
        await tx.query("select private.ingest_nba($1)", [
          { provider: "ESPN NBA", games, details },
        ]);
      } catch {
        await tx.exec("rollback to savepoint batch");
        await tx.query("select private.ingest_nba($1)", [
          { provider: "ESPN NBA", status: "error", details },
        ]);
      }
      // Preserve the actual stored rows before any later upsert can replace them.
      // This selection has no predicate on the expected fixture IDs.
      const result = await tx.query<{ run_id: string }>(
        `
 insert into images(fetch_id,run_id,slate,fixtures)
 select (r->>'fetchId')::uuid,f.id,(r->>'slate')::date,
 coalesce((select jsonb_agg(jsonb_build_object('id',g.provider_id,
 'tipoff',to_char(g.tipoff at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
 'away',g.away_abbreviation,'home',g.home_abbreviation) order by g.provider_id)
 from nba_games g where g.season_type=2 and
 (g.tipoff at time zone 'America/New_York')::date=(r->>'slate')::date),'[]'::jsonb)
 from feed_runs f cross join lateral jsonb_array_elements(f.details->'receipts') r
 where f.provider='ESPN NBA' and f.details->>'token'=$1 returning run_id`,
        [token],
      );
      if (result.rows.length !== fetches.length)
        throw Error("Incomplete receipt write");
      return result.rows[0].run_id;
    });
    // Seal the database commit time immediately while the transaction ID
    // is retained. An interrupted seal leaves a null clock on read.
    await db.query(
      "insert into commits select id,pg_xact_commit_timestamp(xmin) from feed_runs where id=$1",
      [runId],
    );
    return runId;
  }
  // PostgreSQL commit metadata is only available after commit. Never substitute
  // transaction start, scan time or a client acknowledgement for commit time.
  async function read() {
    const receipts = (
      await db.query<{ receipt: Receipt }>(`
 select r || jsonb_build_object('runId',f.id,'committedAt',c.committed_at,
 'incomplete',f.status<>'ok' or (r->>'incomplete')::boolean) as receipt
 from feed_runs f left join commits c on c.run_id=f.id cross join lateral jsonb_array_elements(f.details->'receipts') r
 order by f.created_at,r->>'fetchId'`)
    ).rows.map((x) => x.receipt);
    const images = (
      await db.query<Stored>(`
 select fetch_id::text "fetchId",run_id::text "runId",slate::text,
 to_jsonb(pg_xact_commit_timestamp(xmin)) "committedAt",fixtures from images`)
    ).rows;
    return { receipts, images };
  }
  return { record, read, close: () => db.close() };
}

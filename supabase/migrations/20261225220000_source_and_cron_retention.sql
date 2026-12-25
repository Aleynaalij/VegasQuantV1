-- pg_cron history retention and source_id indexes (Dec 25 capacity work). Applied on production.
--
-- cron.job_run_details had ~780k rows and was never trimmed; ~696k rows older than 7 days were
-- deleted by hand in batches on Dec 25, and this nightly job keeps it at 7 days from now on.
--
-- private.sports_sources (~11 GB) is NOT trimmed here: it is protected by private.immutable()
-- ("Published records are immutable"), so source pages are a permanent audit trail by design.
-- Changing that is a product decision, not a cleanup.

-- FK lookups on source_id. Without these, any delete or key change on a source scans each citing
-- table. (Built CONCURRENTLY on production first; IF NOT EXISTS keeps this file idempotent.)
create index if not exists sports_result_corrections_source_id_idx on private.sports_result_corrections(source_id);
create index if not exists sports_results_source_id_idx on public.sports_results(source_id);
create index if not exists sports_facts_source_id_idx on public.sports_facts(source_id);
create index if not exists sports_markets_source_id_idx on public.sports_markets(source_id);

create or replace function private.purge_cron_history()
returns integer
language plpgsql
security definer
set search_path to ''
set statement_timeout to '50s'
as $$
declare n integer;
begin
  delete from cron.job_run_details where start_time < now() - interval '7 days';
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function private.purge_cron_history() from public, anon, authenticated;

-- Once a night at 09:17 UTC (4:17 AM ET): keep 7 days of job history.
select cron.unschedule(jobid) from cron.job where jobname = 'vq-purge-cron-history';
select cron.schedule('vq-purge-cron-history', '17 9 * * *', 'select private.purge_cron_history()');

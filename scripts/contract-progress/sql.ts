/**
 * The statements the nightly progress job runs as contract_progress_writer
 * (supabase/migrations/20261203214117_contract_progress_writer.sql). They touch only the columns
 * that role is granted; tests/sql/contract-progress-writer.mjs runs these exact statements as it.
 */

/** Active incentives on active NFL contracts for one season, in supported categories and measures. */
export const TRACKED_SQL = `
select i.id, i.season, i.category, i.measure, i.threshold, c.team, p.league_player_id
  from public.contract_incentives i
  join public.contracts c on c.id = i.contract_id
  join public.contract_players p on p.id = c.player_id
 where i.season = $1 and i.incentive_status = 'active'
   and i.category = any($2::text[]) and i.measure = any($3::text[])
   and c.status = 'active' and p.league = 'nfl'
 order by i.id`;

/** The latest snapshot of each given incentive: one row each, however long its history (Codex, #340). */
export const LATEST_SQL = `
select distinct on (incentive_id) incentive_id, stat_value, games_played, games_remaining
  from public.contract_incentive_progress
 where incentive_id = any($1::uuid[])
 order by incentive_id, as_of desc`;

/** Insert snapshots passed as one JSON array. */
export const INSERT_SQL = `
insert into public.contract_incentive_progress
  (incentive_id, as_of, stat_value, games_played, games_remaining, stat_source, computed)
select incentive_id, as_of, stat_value, games_played, games_remaining, stat_source, computed
  from jsonb_to_recordset($1::jsonb) as x(incentive_id uuid, as_of timestamptz, stat_value numeric,
       games_played integer, games_remaining integer, stat_source text, computed jsonb)`;

// Check effective privileges, including grants inherited from PUBLIC. Inspect only metadata.
// The owner must confirm isolation before provisioning a login. This is a drift check.
export const WRITER_GUARD_SQL = `
select current_user as u, session_user as login_role,
  not exists (
    select 1 from pg_catalog.pg_namespace n
    where n.nspname='net' and (
      pg_catalog.has_schema_privilege(n.oid,'USAGE,CREATE')
      or exists (select 1 from pg_catalog.pg_proc f where f.pronamespace=n.oid
                 and pg_catalog.has_function_privilege(f.oid,'EXECUTE'))
      or exists (select 1 from pg_catalog.pg_class c where c.relnamespace=n.oid
        and case when c.relkind='S' then pg_catalog.has_sequence_privilege(c.oid,'USAGE,SELECT,UPDATE')
            when c.relkind in ('r','v','p','m','f') then
              pg_catalog.has_any_column_privilege(c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
              or pg_catalog.has_table_privilege(c.oid,'DELETE,TRUNCATE,TRIGGER')
            else false end)
    )
  ) as isolated`;

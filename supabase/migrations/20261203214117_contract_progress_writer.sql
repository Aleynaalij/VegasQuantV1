-- Least-privilege role for the nightly progress job (Elo, #340), replacing the broad service role.
-- Approved by the CEO on #340. It can read only the columns the job needs to find tracked NFL
-- incentives and their latest snapshot, and it can only insert nflverse progress rows. It cannot
-- publish, update or delete anything, or read sources, revisions, payouts, names or any other table.
--
-- The role is created WITHOUT a login. Its login and password are set out of band by the owner
-- (never in a file, a log or a chat):  alter role contract_progress_writer login password '<secret>';
-- and the connection string is stored as the GitHub secret CONTRACT_PROGRESS_DATABASE_URL.
--
-- Tested in tests/sql/contract-progress-writer.mjs (PGlite), including the negative cases.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'contract_progress_writer') then
    create role contract_progress_writer nologin noinherit connection limit 3;
  end if;
end
$$;

grant usage on schema public to contract_progress_writer;

grant select (id, contract_id, season, category, measure, threshold, incentive_status)
 on public.contract_incentives to contract_progress_writer;
grant select (id, player_id, team, status) on public.contracts to contract_progress_writer;
grant select (id, league, league_player_id) on public.contract_players to contract_progress_writer;
-- Insert into an identity column needs no sequence grant.
grant select (incentive_id, as_of, stat_value, games_played, games_remaining),
 insert (incentive_id, as_of, stat_value, games_played, games_remaining, stat_source, computed)
 on public.contract_incentive_progress to contract_progress_writer;

-- Row-level security stays on; these policies let the role see the registry rows it reconciles and
-- write progress from nflverse only.
create policy progress_writer_read on public.contract_incentives for select to contract_progress_writer using (true);
create policy progress_writer_read on public.contracts for select to contract_progress_writer using (true);
create policy progress_writer_read on public.contract_players for select to contract_progress_writer
 using (league = 'nfl');
create policy progress_writer_read on public.contract_incentive_progress for select to contract_progress_writer using (true);
create policy progress_writer_insert on public.contract_incentive_progress for insert to contract_progress_writer
 with check (stat_source = 'nflverse');

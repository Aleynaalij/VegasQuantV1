-- PROPOSAL ONLY (Elo, #340). NOT A MIGRATION and NOT APPLIED anywhere. It lives under docs/ so no
-- tooling picks it up. Applying it, and creating the login password, needs separate CEO approval.
--
-- A least-privilege role for the nightly progress job, to replace the broad service role. It can read
-- only the columns the job needs to find tracked NFL incentives and their latest snapshot, and it can
-- only insert progress rows. It cannot publish, update or delete anything, or read sources, revisions,
-- or any other table. The job would connect with its own Postgres login, stored as a GitHub secret
-- once approved (the password is set out of band, never in a file).
--
-- Tested against the real migration in tests/sql/contract-progress-writer.mjs (PGlite), including the
-- negative cases.

create role contract_progress_writer nologin noinherit;  -- LOGIN + PASSWORD are set out of band after approval

grant usage on schema public to contract_progress_writer;

grant select (id, contract_id, season, category, measure, threshold, incentive_status)
 on public.contract_incentives to contract_progress_writer;
grant select (id, player_id, team, status) on public.contracts to contract_progress_writer;
grant select (id, league, league_player_id) on public.contract_players to contract_progress_writer;
grant select (incentive_id, as_of, stat_value, games_played, games_remaining),
 insert (incentive_id, as_of, stat_value, games_played, games_remaining, stat_source, computed)
 on public.contract_incentive_progress to contract_progress_writer;
-- The identity column needs its sequence.
grant usage on all sequences in schema public to contract_progress_writer;

-- Row-level security stays on; these policies let the role see the registry rows it reconciles and
-- write progress from nflverse only.
create policy progress_writer_read on public.contract_incentives for select to contract_progress_writer using (true);
create policy progress_writer_read on public.contracts for select to contract_progress_writer using (true);
create policy progress_writer_read on public.contract_players for select to contract_progress_writer
 using (league = 'nfl');
create policy progress_writer_read on public.contract_incentive_progress for select to contract_progress_writer using (true);
create policy progress_writer_insert on public.contract_incentive_progress for insert to contract_progress_writer
 with check (stat_source = 'nflverse');

-- Roll back 20261211180000_nhl_skater_games. Recorded results and their source evidence are untouched.
drop function if exists public.nhl_projection_inputs(integer);
drop trigger if exists nhl_skater_games_on_result on public.sports_results;
drop function if exists private.nhl_skater_games_on_result();
drop function if exists private.nhl_skater_rows(uuid,jsonb);
drop function if exists private.nhl_clock(text);
drop table if exists public.nhl_skater_games;

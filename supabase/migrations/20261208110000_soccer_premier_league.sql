-- Premier League soccer on the shared sports_* feed (sport 'soccer'): fixtures from ESPN's public
-- scoreboard and FanDuel's three-way match result (home / draw / away) and match goals totals.
-- Both settle on 90 minutes plus stoppage time; extra time and penalties never count.
-- Every existing NHL/NCAAB check is unchanged. Each function patch raises if the text it expects
-- has moved, so a drifted definition is reviewed instead of silently skipped.
-- Separate from the staging-only soccer_* pilot tables (draft PR #353): nothing here reads or
-- writes them.
begin;

alter table public.sports_games drop constraint sports_games_sport_check;
alter table public.sports_games add constraint sports_games_sport_check
  check (sport in ('nhl','ncaab','soccer'));
alter table private.sports_feed_settings drop constraint sports_feed_settings_sport_check;
alter table private.sports_feed_settings add constraint sports_feed_settings_sport_check
  check (sport in ('nhl','ncaab','soccer'));
insert into private.sports_feed_settings(sport,props_enabled) values('soccer',false)
  on conflict (sport) do nothing;

create function pg_temp.patch(f text, pairs text[]) returns void language plpgsql as $$
declare d text; i int;
begin
  select pg_get_functiondef(f::regprocedure) into d;
  for i in 1..array_length(pairs,1) by 2 loop
    if position(pairs[i] in d) = 0 then
      raise exception '% changed; review the soccer patch (%)', f, left(pairs[i],60);
    end if;
    d := replace(d, pairs[i], pairs[i+1]);
  end loop;
  execute d;
end $$;

select pg_temp.patch('private.ingest_sports(jsonb)', array[
  $q$if v_sport not in ('nhl','ncaab')$q$,
  $q$if v_sport not in ('nhl','ncaab','soccer')$q$,
  $q$or (v_sport='nhl' and m not in ('h2h','totals','player_points','player_goals','player_goal_scorer_anytime'))$q$,
  $q$or (v_sport='nhl' and m not in ('h2h','totals','player_points','player_goals','player_goal_scorer_anytime'))
   or (v_sport='soccer' and (m not in ('h2h','totals') or (m='totals' and (r->>'line')::numeric*2<>trunc((r->>'line')::numeric*2))))$q$,
  $q$(m in ('h2h','spreads') and (coalesce(r->>'side','') not in ('home','away')$q$,
  $q$(m in ('h2h','spreads') and not (v_sport='soccer' and m='h2h' and r->>'side'='draw' and r->>'selection'='Draw') and (coalesce(r->>'side','') not in ('home','away')$q$,
  $q$case when v_sport='nhl' then 'including_overtime_shootout' else 'including_overtime' end$q$,
  $q$case when v_sport='nhl' then 'including_overtime_shootout' when v_sport='soccer' then 'regulation_90' else 'including_overtime' end$q$
]);

select pg_temp.patch('private.ingest_sports_books(jsonb)', array[
  $q$if v_sport not in ('nhl','ncaab')$q$,
  $q$if v_sport not in ('nhl','ncaab','soccer')$q$,
  $q$or (v_sport='nhl' and coalesce(m,'') not in ('h2h','totals','player_points','player_goals','player_goal_scorer_anytime'))$q$,
  $q$or (v_sport='nhl' and coalesce(m,'') not in ('h2h','totals','player_points','player_goals','player_goal_scorer_anytime'))
   or (v_sport='soccer' and coalesce(m,'') not in ('h2h','totals'))$q$
]);

-- 20 credits a day: one h2h+totals refresh costs 2, so about ten refreshes on a match day.
select pg_temp.patch('public.sports_reserve_credits(text,integer)', array[
  $q$case when p_sport='nhl' then 150 else 50 end$q$,
  $q$case when p_sport='nhl' then 150 when p_sport='soccer' then 20 else 50 end$q$
]);

select pg_temp.patch('public.sports_home(text,integer)', array[
  $q$sport in ('nhl','ncaab')$q$,
  $q$sport in ('nhl','ncaab','soccer')$q$
]);

commit;

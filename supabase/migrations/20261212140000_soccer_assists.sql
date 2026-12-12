-- Soccer book comparisons only. No changes to grading, access or caps.
begin;

alter table public.sports_book_quotes drop constraint sports_book_quotes_market_check;
alter table public.sports_book_quotes add constraint sports_book_quotes_market_check
  check (market in ('h2h','spreads','totals','player_points','player_goals','player_goal_scorer_anytime','player_shots_on_target','player_assists'));

create function pg_temp.patch_soccer_assists(f text, pairs text[]) returns void language plpgsql as $$
declare d text; i int;
begin
  select pg_get_functiondef(f::regprocedure) into d;
  for i in 1..array_length(pairs,1) by 2 loop
    if position(pairs[i] in d) = 0 then
      raise exception '% changed; review the soccer props patch (%)', f, left(pairs[i],60);
    end if;
    d := replace(d, pairs[i], pairs[i+1]);
  end loop;
  execute d;
end $$;

select pg_temp.patch_soccer_assists('private.ingest_sports_books(jsonb)', array[
  $q$or (v_sport='soccer' and coalesce(m,'') not in ('h2h','totals','player_goal_scorer_anytime','player_shots_on_target'))$q$,
  $q$or (v_sport='soccer' and coalesce(m,'') not in ('h2h','totals','player_goal_scorer_anytime','player_shots_on_target','player_assists'))$q$
]);
commit;

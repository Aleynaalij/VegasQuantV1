-- Premier League player props (Mike, Dec 8): anytime goalscorer and shots on target from the books
-- that post them (BetMGM, Caesars, BetRivers, Fanatics). FanDuel and DraftKings post no Premier
-- League player markets, so these live only in sports_book_quotes; sports_markets keeps soccer to
-- FanDuel's match result and goals line, and selections, grading and publication are unchanged.
-- The soccer day goes from 20 to 40 credits: 20 for match lines as before, 20 for props (split in
-- sports-sync's cadence). Every NHL/NCAAB check is unchanged. Each function patch raises if the text
-- it expects has moved, so a drifted definition is reviewed instead of silently skipped.
begin;

alter table public.sports_book_quotes drop constraint sports_book_quotes_market_check;
alter table public.sports_book_quotes add constraint sports_book_quotes_market_check
  check (market in ('h2h','spreads','totals','player_points','player_goals','player_goal_scorer_anytime','player_shots_on_target'));

create function pg_temp.patch(f text, pairs text[]) returns void language plpgsql as $$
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

select pg_temp.patch('private.ingest_sports_books(jsonb)', array[
  $q$or (v_sport='soccer' and coalesce(m,'') not in ('h2h','totals'))$q$,
  $q$or (v_sport='soccer' and coalesce(m,'') not in ('h2h','totals','player_goal_scorer_anytime','player_shots_on_target'))$q$
]);

-- 40 credits a day: 20 for h2h+totals refreshes, 20 for two prop pulls (2 credits each) per match.
select pg_temp.patch('public.sports_reserve_credits(text,integer)', array[
  $q$when p_sport='soccer' then 20$q$,
  $q$when p_sport='soccer' then 40$q$
]);

-- A full Premier League round is ten matches.
update private.sports_feed_settings set props_enabled = true, max_prop_events = 10 where sport = 'soccer';

commit;

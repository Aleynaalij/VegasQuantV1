-- NHL daily Odds API allowance doubles from 150 to 300 credits (Mike, Dec 11). sports-sync splits it
-- 60 for game lines and 240 for player props, with the props ledger kept in the prop cache. At 150
-- shared, props ran the day dry by mid-morning and the evening slate had no current prices.
-- College (50) and soccer (40) are unchanged; the >1000 account reserve still stops every sport.
-- The patch raises if the expected text has moved, so a drifted definition is reviewed, not skipped.
begin;

create or replace function pg_temp.patch(f text, pairs text[]) returns void language plpgsql as $$
declare d text; i int;
begin
  select pg_get_functiondef(f::regprocedure) into d;
  for i in 1..array_length(pairs,1) by 2 loop
    if position(pairs[i] in d) = 0 then
      raise exception '% changed; review the NHL credit day patch (%)', f, left(pairs[i],60);
    end if;
    d := replace(d, pairs[i], pairs[i+1]);
  end loop;
  execute d;
end $$;

select pg_temp.patch('public.sports_reserve_credits(text,integer)', array[
  $q$when p_sport='nhl' then 150$q$,
  $q$when p_sport='nhl' then 300$q$
]);

commit;

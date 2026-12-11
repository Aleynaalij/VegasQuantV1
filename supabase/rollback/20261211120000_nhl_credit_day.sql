-- Rollback: NHL daily allowance back to 150. Redeploy the previous sports-sync (60/240 split removed)
-- first, so lines do not pace against a 60-credit share under a 150 cap.
begin;

create or replace function pg_temp.patch(f text, pairs text[]) returns void language plpgsql as $$
declare d text; i int;
begin
  select pg_get_functiondef(f::regprocedure) into d;
  for i in 1..array_length(pairs,1) by 2 loop
    if position(pairs[i] in d) = 0 then
      raise exception '% changed; review the NHL credit day rollback (%)', f, left(pairs[i],60);
    end if;
    d := replace(d, pairs[i], pairs[i+1]);
  end loop;
  execute d;
end $$;

select pg_temp.patch('public.sports_reserve_credits(text,integer)', array[
  $q$when p_sport='nhl' then 300$q$,
  $q$when p_sport='nhl' then 150$q$
]);

commit;

-- College basketball game totals (Over/Under), alongside the moneyline and spread. Widens only the
-- NCAAB market allowlist in the two ingest functions; every other check (FanDuel binding, upcoming
-- game, fresh observation, sane price, Over/Under with a line) is unchanged. Grading already scores
-- totals for any sport from the final's away + home score.
do $$
declare d text; f text;
begin
 foreach f in array array['private.ingest_sports(jsonb)', 'private.ingest_sports_books(jsonb)'] loop
  select pg_get_functiondef(f::regprocedure) into d;
  if position($q$(v_sport='ncaab' and m not in ('h2h','spreads'))$q$ in d) > 0 then
   execute replace(d, $q$(v_sport='ncaab' and m not in ('h2h','spreads'))$q$, $q$(v_sport='ncaab' and m not in ('h2h','spreads','totals'))$q$);
  elsif position($q$(v_sport='ncaab' and coalesce(m,'') not in ('h2h','spreads'))$q$ in d) > 0 then
   execute replace(d, $q$(v_sport='ncaab' and coalesce(m,'') not in ('h2h','spreads'))$q$, $q$(v_sport='ncaab' and coalesce(m,'') not in ('h2h','spreads','totals'))$q$);
  else
   raise exception '% changed; review the NCAAB market allowlist', f;
  end if;
 end loop;
end $$;

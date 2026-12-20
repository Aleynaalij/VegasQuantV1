begin;
-- Goals model inputs for every league (Mike, Dec 20): completed games now carry team shots and red
-- cards ("stats"). Days saved before that are fetched once more, newest first, through the same
-- free ESPN batch (no Odds API credits). A day whose games all have "stats" (null counts included)
-- is never re-selected for this reason, so the backfill ends by itself.
create or replace function public.competition_batch() returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; today date:=(now() at time zone 'America/New_York')::date;
begin
 if not pg_try_advisory_xact_lock(hashtext('competition-days')) then return '[]'; end if;
 insert into private.competition_days(league,day)
 select l,today-i from unnest(array['esp.1','fra.1','ita.1','ger.1','uefa.champions','por.1','ned.1','eng.fa','ita.coppa_italia','uefa.europa','tur.1','ksa.1','sco.1','bra.1']) l,
 generate_series(0,today-(date_trunc('year',today)::date+make_interval(months=>((extract(month from today)::int-1)/4)*4-32))::date) i
 where i<=2 or not exists(select from private.competition_days where day=today-3) on conflict do nothing;
 with todo as (select league,day from private.competition_days
 where (attempts<3 or day>=today-2) and retry_at<=now() and (checked_at is null or (day>=today-2 and checked_at<now()-interval '6 hours') or (day<today-2 and checked_at<day+interval '2 days')
  or (checked_at is not null and jsonb_typeof(games)='array' and exists(select from jsonb_array_elements(games) g where not g ? 'stats')))
 order by day desc,league limit 30 for update skip locked),
 upd as (update private.competition_days d set retry_at=now()+interval '30 minutes',attempts=attempts+1 from todo t where (d.league,d.day)=(t.league,t.day) returning d.league,d.day)
 select coalesce(jsonb_agg(upd),'[]') into result from upd; return result;
end $$;
revoke all on function public.competition_batch() from public,anon,authenticated;
grant execute on function public.competition_batch() to service_role;
commit;

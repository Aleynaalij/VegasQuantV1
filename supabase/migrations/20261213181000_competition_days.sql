begin;
-- Persist each checked date, including confirmed empty boards, separately from missing days.
create table private.competition_days(
 league text not null, day date not null, games jsonb, checked_at timestamptz,
 retry_at timestamptz not null default '-infinity', attempts int not null default 0,
 primary key(league,day)
);
alter table private.competition_days enable row level security;
create function public.competition_batch() returns jsonb language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/New_York')::date;
begin
 if not pg_try_advisory_xact_lock(hashtext('competition-days')) then return '[]'; end if;
 insert into private.competition_days(league,day)
 select l,today-i from unnest(array['esp.1','fra.1','ita.1','ger.1','uefa.champions','por.1','ned.1','eng.fa','ita.coppa_italia','uefa.europa','tur.1','ksa.1','sco.1','bra.1']) l,
 generate_series(0,today-(date_trunc('year',today)::date+make_interval(months=>((extract(month from today)::int-1)/4)*4-32))::date) i
 where i<=2 or not exists(select from private.competition_days where day=today-3) on conflict do nothing;
 return (with todo as (select league,day from private.competition_days
 where (attempts<3 or day>=today-2) and retry_at<=now() and (checked_at is null or (day>=today-2 and checked_at<now()-interval '6 hours') or (day<today-2 and checked_at<day+interval '2 days'))
 order by day desc,league limit 30 for update skip locked),
 upd as (update private.competition_days d set retry_at=now()+interval '30 minutes',attempts=attempts+1 from todo t where (d.league,d.day)=(t.league,t.day) returning d.league,d.day)
 select coalesce(jsonb_agg(upd),'[]') from upd);
end $$;
create function public.competition_days_save(batch jsonb) returns void language plpgsql security definer set search_path='' as $$
begin
 update private.competition_days d set games=t.games,checked_at=now(),attempts=0
 from jsonb_to_recordset(batch) as t(league text,day date,games jsonb)
 where (t.league,t.day)=(d.league,d.day) and jsonb_typeof(t.games)='array' and not exists(
 select from jsonb_array_elements(t.games) g where (g->>'id'=t.league||':'||(g->>'provider_id') and g->>'sport'='soccer' and g->>'completed'='true') is not true);
end $$;
revoke all on function public.competition_batch(),public.competition_days_save(jsonb) from public,anon,authenticated;
grant execute on function public.competition_batch(),public.competition_days_save(jsonb) to service_role;
-- Retire the unused range staging table only if empty.
do $$begin if exists(select from private.competition_history) then raise exception 'History exists';end if;end$$;
drop function public.competition_history_write(text,date,date,jsonb);
create or replace function public.competition_history_read(l text,a date,b date)
returns jsonb language sql stable security definer set search_path='' as $$
 with days as materialized (select day,games from private.competition_days
 where league=l and day between a and b and b between a and a+123 and checked_at is not null
 and auth.uid() is not null and private.has_membership() and private.age_member_allowed())
 select jsonb_build_object('complete',(select count(*) from days)=b-a+1,
 'games',coalesce(jsonb_agg(g),'[]')) from days cross join lateral jsonb_array_elements(games) g
$$;
drop table private.competition_history;
commit;

-- Separate from the single-league EPL training store. No public table grants.
begin;
create table private.competition_history (
 league text not null check(league in ('esp.1','fra.1','ita.1','ger.1','uefa.champions','por.1','ned.1','eng.fa','ita.coppa_italia','uefa.europa','tur.1','ksa.1','sco.1','bra.1')),
 first_day date not null,last_day date not null check(last_day between first_day and first_day+123),
 games jsonb not null check(jsonb_typeof(games)='array' and jsonb_array_length(games)<1000),
 checked_at timestamptz not null default now(),
 primary key(league,first_day)
);
alter table private.competition_history enable row level security;
create function public.competition_history_write(l text,a date,b date,rows_in jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from jsonb_array_elements(rows_in) g where
   (g->>'id'=l||':'||(g->>'provider_id') and g->>'sport'='soccer' and g->>'completed'='true'
   and (g->>'start_time')::timestamptz >= a-1 and (g->>'start_time')::timestamptz < b+2) is not true)
 then raise exception 'Wrong competition or interval'; end if;
 insert into private.competition_history(league,first_day,last_day,games)
 values(l,a,b,rows_in) on conflict(league,first_day) do update
 set games=excluded.games,last_day=excluded.last_day,checked_at=now()
 where excluded.last_day>=competition_history.last_day and
 jsonb_array_length(excluded.games)>=jsonb_array_length(competition_history.games);
end $$;
revoke all on function public.competition_history_write from public,anon,authenticated;
grant execute on function public.competition_history_write to service_role;
create function public.competition_history_read(l text,a date,b date)
returns jsonb language sql stable security definer set search_path='' as $$
 select games from private.competition_history where league=l and first_day=a and last_day=b
 and (last_day<current_date-2 or checked_at>now()-interval '6 hours')
 and auth.uid() is not null and private.has_membership() and private.age_member_allowed()
$$;
revoke all on function public.competition_history_read from public,anon;
grant execute on function public.competition_history_read to authenticated;
commit;

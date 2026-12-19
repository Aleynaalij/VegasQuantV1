begin;
-- Player appearances for every domestic competition (Mike, Dec 19), the same history the Premier
-- League's prop cards read. Rows come only from ESPN final summaries that agree with the stored
-- result (teams, kickoff and score). A summary that fails the checks is recorded without players
-- and retried twice, twelve hours apart; it is never filled with guessed zeros.
create table private.competition_appearances(
 league text not null check (league in ('esp.1','fra.1','ita.1','ger.1','por.1','ned.1','tur.1','ksa.1','sco.1','bra.1')),
 event text not null check (event ~ '^\d{6,12}$'),
 players jsonb check (players is null or (jsonb_typeof(players)='array' and jsonb_array_length(players) between 22 and 46)),
 attempts int not null default 1,
 checked_at timestamptz not null default now(),
 primary key(league,event)
);
alter table private.competition_appearances enable row level security;
revoke all on private.competition_appearances from public,anon,authenticated,service_role;

-- Finished league games of the last 365 days, newest first, from the stored ESPN results.
create function private.competition_finals(l text) returns table(event text,kickoff timestamptz,home jsonb,away jsonb,hg int,ag int)
language sql stable security definer set search_path='' as $$
 select x->>'provider_id',(x->>'start_time')::timestamptz,x->'home',x->'away',(x->>'home_score')::int,(x->>'away_score')::int
 from private.competition_days d cross join lateral jsonb_array_elements(coalesce(d.games,'[]')) x
 where d.league=l and d.day>=current_date-366 and x->>'status'='STATUS_FULL_TIME' and x->>'completed'='true'
 and x->>'provider_id' ~ '^\d{6,12}$' and x->>'home_score' ~ '^\d+$' and x->>'away_score' ~ '^\d+$'
 and (x->>'start_time')::timestamptz between now()-interval '365 days' and now()-interval '90 minutes'
$$;
revoke all on function private.competition_finals(text) from public,anon,authenticated,service_role;

-- Maintenance: up to `per_league` summaries still to read in each league (service role only).
create function public.competition_form_missing(per_league int default 25) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('league',league,'event',event) order by league,kickoff desc),'[]') from (
  select l league,f.event,f.kickoff,row_number() over (partition by l order by f.kickoff desc,f.event) r
  from unnest(array['esp.1','fra.1','ita.1','ger.1','por.1','ned.1','tur.1','ksa.1','sco.1','bra.1']) l
  cross join lateral private.competition_finals(l) f
  left join private.competition_appearances a on a.league=l and a.event=f.event
  where a.event is null or (a.players is null and a.attempts<3 and a.checked_at<now()-interval '12 hours')
 ) t where r<=least(greatest(per_league,1),40)
$$;
-- A summary is verified only when it carries players and agrees with the stored final.
create function private.competition_form_verified(b jsonb) returns boolean
language sql stable security definer set search_path='' as $$
 select jsonb_typeof(b->'players')='array' and exists(select 1 from private.competition_finals(b->>'league') f
  where f.event=b->>'event' and f.kickoff=(b->>'kickoff')::timestamptz
  and f.home->>'provider_id'=b->>'homeId' and f.away->>'provider_id'=b->>'awayId'
  and f.hg=(b->>'hg')::int and f.ag=(b->>'ag')::int)
$$;
revoke all on function private.competition_form_verified(jsonb) from public,anon,authenticated,service_role;
create function public.competition_form_save(batch jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if jsonb_typeof(batch)<>'array' or jsonb_array_length(batch)>400 then raise invalid_parameter_value; end if;
 insert into private.competition_appearances(league,event,players)
 select b->>'league',b->>'event',b->'players' from jsonb_array_elements(batch) b
 where private.competition_form_verified(b)
 on conflict(league,event) do update set players=excluded.players,checked_at=now()
 where private.competition_appearances.players is null;
 get diagnostics n=row_count;
 -- Everything else (failed checks, or a summary that disagrees with the stored result) counts as
 -- an attempt without players, so it waits twelve hours and stops after three tries.
 insert into private.competition_appearances(league,event,players)
 select b->>'league',b->>'event',null from jsonb_array_elements(batch) b
 where not private.competition_form_verified(b)
 on conflict(league,event) do update set attempts=private.competition_appearances.attempts+1,checked_at=now()
 where private.competition_appearances.players is null;
 return n;
end $$;
revoke all on function public.competition_form_missing(int),public.competition_form_save(jsonb) from public,anon,authenticated;
grant execute on function public.competition_form_missing(int),public.competition_form_save(jsonb) to service_role;

-- Members only: both clubs' last 30 league games with their players (null = not yet verified).
create function private.competition_player_form(l text,home text,away text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or private.has_membership() is not true or private.age_member_allowed() is not true then
   raise insufficient_privilege;
 end if;
 if l not in ('esp.1','fra.1','ita.1','ger.1','por.1','ned.1','tur.1','ksa.1','sco.1','bra.1')
   or home !~ '^\d{1,10}$' or away !~ '^\d{1,10}$' or home=away then
   raise invalid_parameter_value;
 end if;
 return (
  with finals as materialized (select * from private.competition_finals(l))
  select coalesce(jsonb_agg(jsonb_build_object('club',c.club,'event',m.event,'date',m.kickoff,
    'opponent',case when m.home->>'provider_id'=c.club then m.away->>'name' else m.home->>'name' end,
    'players',(select jsonb_agg(p) from jsonb_array_elements(a.players) p where p->>'club'=c.club)
  ) order by m.kickoff desc,m.event),'[]')
  from unnest(array[home,away]) c(club)
  cross join lateral (select * from finals f where c.club in (f.home->>'provider_id',f.away->>'provider_id')
   order by f.kickoff desc,f.event limit 30) m
  left join private.competition_appearances a on a.league=l and a.event=m.event
 );
end $$;
create function public.competition_player_form(l text,home text,away text) returns jsonb
language sql stable security invoker set search_path='' as $$select private.competition_player_form(l,home,away)$$;
revoke all on function private.competition_player_form(text,text,text),public.competition_player_form(text,text,text) from public,anon,authenticated,service_role;
grant execute on function private.competition_player_form(text,text,text),public.competition_player_form(text,text,text) to authenticated;

-- Every 15 minutes: read up to 25 missing summaries per league from ESPN (no odds credits).
select cron.schedule('competition-player-history','7,22,37,52 * * * *',$job$
 select net.http_post(url:='https://uowearboulykfcwnuirn.supabase.co/functions/v1/competition-sync',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='vq_source_sync_token')),body:='{"form":true}'::jsonb,timeout_milliseconds:=100000);
$job$);
commit;

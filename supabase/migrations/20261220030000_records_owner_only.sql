begin;
-- Records are owner-only for every sport until each sport's grading has been audited. NFL records
-- were already private in the app; NBA, NHL and college basketball records were readable by anyone,
-- signed in or not. Both aggregates now require a verified administrator, and anon loses execute.
-- The bodies are unchanged apart from the guard.
create or replace function public.sports_records(p_sport text)
returns jsonb language plpgsql stable set search_path to '' as $function$
begin
 if not coalesce(private.is_admin(), false) then
  raise exception 'Records are private' using errcode = '42501';
 end if;
 return (
  select jsonb_build_object('selections',count(*),'win',count(*) filter(where grade='WIN'),'loss',count(*) filter(where grade='LOSS'),'push',count(*) filter(where grade='PUSH'),'void',count(*) filter(where grade='VOID'),'pending',count(*) filter(where grade='PENDING'))
  from (select public.sports_grade_market(s.market_id) grade from public.sports_selections s join public.sports_games g on g.id=s.game_id where g.sport=p_sport)x
 );
end
$function$;

create or replace function public.nba_editorial_records()
returns jsonb language plpgsql stable set search_path to '' as $function$
begin
 if not coalesce(private.is_admin(), false) then
  raise exception 'Records are private' using errcode = '42501';
 end if;
 return (
  with current_picks as (
   select p.* from public.nba_editorial_picks p
   where not exists(select 1 from public.nba_editorial_picks newer where newer.supersedes_id=p.id)
  ), grades as (
   select case when r.status='FINAL' and g.status='STATUS_FINAL' then public.nba_grade(p.game_id,p.market,p.direction,p.line,p.player)
     else 'PENDING' end as grade, r.status
   from current_picks p join public.nba_games g on g.id=p.game_id left join public.nba_result_progress r on r.game_id=p.game_id
  )
  select jsonb_build_object('selections',count(*),'win',count(*) filter(where grade='WIN'),
   'loss',count(*) filter(where grade='LOSS'),'push',count(*) filter(where grade='PUSH'),
   'void',count(*) filter(where grade='VOID'),
   'pending',count(*) filter(where grade not in ('WIN','LOSS','PUSH','VOID') or grade is null),
   'review',count(*) filter(where status='CONFLICT' or grade='REVIEW')) from grades
 );
end
$function$;

revoke execute on function public.sports_records(text), public.nba_editorial_records() from public, anon;
grant execute on function public.sports_records(text), public.nba_editorial_records() to authenticated, service_role;
commit;

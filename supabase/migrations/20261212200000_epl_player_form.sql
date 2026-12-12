begin;
create table private.epl_appearances(
 event text primary key references private.soccer_model_matches(espn_id),
 players jsonb not null check(jsonb_typeof(players)='array' and jsonb_array_length(players) between 22 and 46),
 retrieved_at timestamptz not null default now()
);
alter table private.epl_appearances enable row level security;
revoke all on private.epl_appearances from public,anon,authenticated,service_role;

-- Maintenance is explicit and bounded to already indexed EPL finals.
create function public.epl_form_missing(omit text[] default '{}') returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(espn_id order by kickoff desc,espn_id),'[]') from (
 select espn_id,kickoff from private.soccer_model_matches m
 where not (m.espn_id=any(omit)) and kickoff between now()-interval '365 days' and now()-interval '90 minutes'
 and not exists(select 1 from private.epl_appearances a where a.event=m.espn_id)
 order by kickoff desc,espn_id limit 12) t
$$;
create function public.epl_form_save(batch jsonb) returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 insert into private.epl_appearances(event,players)
 select m.espn_id,b->'players' from jsonb_array_elements(batch)b join private.soccer_model_matches m
 on m.espn_id=b->>'event' and m.kickoff=(b->>'kickoff')::timestamptz
 and m.home=b->>'home' and m.away=b->>'away' and m.hg=(b->>'hg')::int and m.ag=(b->>'ag')::int
 where m.kickoff<now()-interval '90 minutes'
 on conflict(event) do nothing;
 get diagnostics n=row_count;
 return n;
end $$;
revoke all on function public.epl_form_missing(text[]),public.epl_form_save(jsonb) from public,anon,authenticated;
grant execute on function public.epl_form_missing(text[]),public.epl_form_save(jsonb) to service_role;

create function private.epl_player_form(fixture uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or private.has_membership() is not true or private.age_member_allowed() is not true then
   raise insufficient_privilege;
 end if;
 return (with clubs as (
 select g.payload->s->>'name' as club_name,g.payload->s->>'provider_id' as club
 from public.sports_games g cross join unnest(array['home','away']) s
 where g.id=fixture and g.sport='soccer' and g.start_time>now() and g.start_time<now()+interval '10 days'
 and g.payload->>'status' in ('SCHEDULED','STATUS_SCHEDULED')
 and g.payload->>'completed'='false' and g.payload->>'start_time_tbd'='false'
 )
 select coalesce(jsonb_agg(jsonb_build_object('club',c.club,'event',m.espn_id,'date',m.kickoff,
   'opponent',case when m.home=c.club_name then m.away else m.home end,
   'players',(select jsonb_agg(p) from jsonb_array_elements(a.players)p where p->>'club'=c.club)
 ) order by m.kickoff desc,m.espn_id),'[]')
 from clubs c cross join lateral (
   select * from private.soccer_model_matches h
   where c.club_name in (h.home,h.away) and h.kickoff between now()-interval '365 days' and now()
   order by h.kickoff desc,h.espn_id limit 30
 ) m left join private.epl_appearances a on a.event=m.espn_id
 -- A newly final game can arrive before the history sync. Hide that club until it catches up.
 where not exists (
   select 1 from public.sports_games f where f.sport='soccer'
   and f.start_time>now()-interval '365 days' and f.payload->>'completed'='true'
   and c.club in (f.payload#>>'{home,provider_id}',f.payload#>>'{away,provider_id}')
   and not exists (select 1 from private.soccer_model_matches z where z.espn_id=f.provider_id)
  ));
end $$;
create function public.epl_player_form(fixture uuid) returns jsonb language sql stable security invoker set search_path='' as $$select private.epl_player_form(fixture)$$;
revoke all on function private.epl_player_form(uuid),public.epl_player_form(uuid) from public,anon,authenticated,service_role;
grant execute on function private.epl_player_form(uuid),public.epl_player_form(uuid) to authenticated;
commit;

begin;
create table private.competition_games(
 id uuid primary key default gen_random_uuid(),league text not null, event text not null,
 book_event text not null unique, start_time timestamptz not null, payload jsonb not null,
 checked_at timestamptz not null default now(), lines jsonb, props jsonb,
 unique(league,event),check(event ~ '^[0-9]+$' and book_event ~ '^[a-f0-9]{32}$'),
 check(payload->>'id'=league||':'||event and payload->>'provider_id'=event and payload->>'sport'='soccer')
);
alter table private.competition_games enable row level security;
create function public.competition_prices_write(l text,fixture jsonb,external_id text,kind text,prices jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
 if (kind in ('lines','props') and fixture->>'status' in ('STATUS_SCHEDULED','SCHEDULED') and
 fixture->>'start_time_tbd'='false' and fixture->>'completed'='false' and
 (fixture->>'start_time')::timestamptz>now() and jsonb_typeof(prices)='array' and
 exists(select 1 from private.competition_days where league=l)) is not true then raise exception 'Invalid fixture'; end if;
 insert into private.competition_games(league,event,book_event,start_time,payload,lines,props)
 values(l,fixture->>'provider_id',external_id,(fixture->>'start_time')::timestamptz,fixture,
 case when kind='lines' then prices end,case when kind='props' then prices end)
 on conflict (league,event) do update set checked_at=now(),payload=excluded.payload,
 lines=coalesce(excluded.lines,competition_games.lines),props=coalesce(excluded.props,competition_games.props)
 where competition_games.start_time=excluded.start_time and competition_games.book_event=excluded.book_event
 and competition_games.payload#>>'{home,provider_id}'=excluded.payload#>>'{home,provider_id}'
 and competition_games.payload#>>'{away,provider_id}'=excluded.payload#>>'{away,provider_id}';
 if not found then raise exception 'Fixture binding changed'; end if;
end $$;
revoke all on function public.competition_prices_write from public,anon,authenticated;
grant execute on function public.competition_prices_write to service_role;
create function public.competition_prices(l text,ev text)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',id,'game',payload,'rows',
 (select coalesce(jsonb_agg(jsonb_build_object('game_id',g.id,'observed_at',q->>'observed_at','payload',q)),'[]')
 from jsonb_array_elements(coalesce(lines,'[]')||coalesce(props,'[]')) q
 where (q->>'observed_at')::timestamptz between now()-interval '24 hours' and now()))
 from private.competition_games g where league=l and event=ev and start_time>now() and checked_at>now()-interval '24 hours'
 and auth.uid() is not null and private.has_membership() and private.age_member_allowed()
$$;
revoke all on function public.competition_prices from public,anon;
grant execute on function public.competition_prices to authenticated;
commit;

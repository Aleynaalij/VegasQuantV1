-- Per-quarter player lines (points, rebounds, assists by period) for first-quarter and quarter
-- props. Derived from ESPN's play-by-play in the same game summary the box score comes from, and
-- recorded only when every recorded player's periods add up exactly to his recorded box score.
-- Append-only, read like the box score. Periods 5+ are overtimes.
create table public.nba_player_periods(
 game_id uuid not null,
 athlete_id text not null,
 period integer not null check (period between 1 and 10),
 points integer not null check (points between 0 and 99),
 rebounds integer not null check (rebounds between 0 and 99),
 assists integer not null check (assists between 0 and 99),
 recorded_at timestamptz not null default now(),
 primary key(game_id, athlete_id, period),
 foreign key(game_id, athlete_id) references public.nba_player_results(game_id, athlete_id));
create trigger immutable_nba_player_periods before update or delete on public.nba_player_periods
 for each row execute function private.immutable();
alter table public.nba_player_periods enable row level security;
grant select on public.nba_player_periods to anon, authenticated, service_role;
create policy public_read on public.nba_player_periods for select to anon, authenticated using (true);
create policy age_verified_account on public.nba_player_periods as restrictive for all to authenticated
 using ((select private.age_member_allowed()));

-- Games whose play-by-play did not add up, so the backfill waits before reading them again.
create table private.nba_period_checks(
 game_id uuid primary key references public.nba_games(id),
 status text not null,
 detail text,
 checked_at timestamptz not null default now());
alter table private.nba_period_checks enable row level security;
revoke all on private.nba_period_checks from public, anon, authenticated;

-- p = {provider_id, periods, players:[{athlete_id, periods:[{period, points, rebounds, assists}]}]}.
-- periods is the number of periods played (4, or more with overtime). Every player who played must
-- have exactly periods 1..periods, each a whole number, summing to his recorded points, rebounds and
-- assists; a player who did not play must have nothing. Anything else is refused as a whole game.
create function private.record_nba_player_periods(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare g public.nba_games; np integer; bad integer; n integer;
begin
 select * into g from public.nba_games where provider_id = p->>'provider_id';
 if not found then return jsonb_build_object('status','UNKNOWN_GAME'); end if;
 if not exists (select 1 from public.nba_game_results where game_id = g.id) then return jsonb_build_object('status','PENDING'); end if;
 if exists (select 1 from public.nba_player_periods where game_id = g.id) then return jsonb_build_object('status','RECORDED'); end if;
 np := case when coalesce(p->>'periods','') ~ '^\d{1,2}$' then (p->>'periods')::int end;
 if np is null or np < 4 or np > 10 then
  insert into private.nba_period_checks(game_id,status,detail,checked_at) values(g.id,'MISMATCH','period count unreadable',now())
  on conflict(game_id) do update set status=excluded.status, detail=excluded.detail, checked_at=now();
  return jsonb_build_object('status','MISMATCH','players',0);
 end if;
 select count(*) into bad from public.nba_player_results r
  left join lateral (select e as x from jsonb_array_elements(case when jsonb_typeof(p->'players') = 'array' then p->'players' else '[]'::jsonb end) e
   where e->>'athlete_id' = r.athlete_id limit 1) j on true
  left join lateral (
   select count(*)::int n, count(distinct v.pe)::int d, min(v.pe) lo, max(v.pe) hi,
    count(*) filter (where v.pe is null or v.pts is null or v.reb is null or v.ast is null)::int junk,
    coalesce(sum(v.pts),0)::int pts, coalesce(sum(v.reb),0)::int reb, coalesce(sum(v.ast),0)::int ast
   from (select case when q->>'period' ~ '^\d{1,2}$' then (q->>'period')::int end pe,
     case when q->>'points' ~ '^\d{1,2}$' then (q->>'points')::int end pts,
     case when q->>'rebounds' ~ '^\d{1,2}$' then (q->>'rebounds')::int end reb,
     case when q->>'assists' ~ '^\d{1,2}$' then (q->>'assists')::int end ast
    from jsonb_array_elements(case when jsonb_typeof(j.x->'periods') = 'array' then j.x->'periods' else '[]'::jsonb end) q) v) s on true
  where r.game_id = g.id and case
   when j.x is null then true
   when s.junk > 0 then true
   when r.played and (s.n <> np or s.d <> np or s.lo <> 1 or s.hi <> np) then true
   when s.pts <> r.points or s.reb <> r.rebounds or s.ast <> r.assists then true
   else false end;
 if bad > 0 then
  insert into private.nba_period_checks(game_id,status,detail,checked_at) values(g.id,'MISMATCH',bad||' player lines differ from the recorded box score',now())
  on conflict(game_id) do update set status=excluded.status, detail=excluded.detail, checked_at=now();
  return jsonb_build_object('status','MISMATCH','players',bad);
 end if;
 insert into public.nba_player_periods(game_id, athlete_id, period, points, rebounds, assists)
 select g.id, r.athlete_id, (q->>'period')::int, (q->>'points')::int, (q->>'rebounds')::int, (q->>'assists')::int
  from public.nba_player_results r
  join lateral (select e as x from jsonb_array_elements(p->'players') e where e->>'athlete_id' = r.athlete_id limit 1) j on true
  cross join lateral jsonb_array_elements(j.x->'periods') q
  where r.game_id = g.id and r.played;
 get diagnostics n = row_count;
 delete from private.nba_period_checks where game_id = g.id;
 return jsonb_build_object('status','RECORDED','rows',n);
end $$;
create function public.record_nba_player_periods(p jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select private.record_nba_player_periods(p) $$;

-- Recorded games still missing periods, newest first; a game that failed is retried after 12 hours.
create function private.nba_player_periods_missing(p_limit integer) returns table(id uuid, provider_id text, away_team text, home_team text, tipoff timestamptz)
language sql stable security definer set search_path='' as $$
 select g.id, g.provider_id, g.away_team, g.home_team, g.tipoff from public.nba_game_results r join public.nba_games g on g.id = r.game_id
 where not exists (select 1 from public.nba_player_periods s where s.game_id = r.game_id)
  and not exists (select 1 from private.nba_period_checks c where c.game_id = r.game_id and c.checked_at > now() - interval '12 hours')
 order by g.tipoff desc limit greatest(0, least(p_limit, 30))
$$;
create function public.nba_player_periods_missing(p_limit integer) returns table(id uuid, provider_id text, away_team text, home_team text, tipoff timestamptz)
language sql security invoker set search_path='' as $$ select * from private.nba_player_periods_missing(p_limit) $$;
revoke all on function private.record_nba_player_periods(jsonb), public.record_nba_player_periods(jsonb),
 private.nba_player_periods_missing(integer), public.nba_player_periods_missing(integer) from public, anon, authenticated;
grant execute on function private.record_nba_player_periods(jsonb), public.record_nba_player_periods(jsonb),
 private.nba_player_periods_missing(integer), public.nba_player_periods_missing(integer) to service_role;

-- Shot charts, on/off splits and team possessions, from the same ESPN game summary as the box
-- score. Each part is recorded on its own, only when it agrees with what is already recorded:
--   nba_shots         every field goal attempt; per player the makes, attempts, threes made and
--                     three attempts must equal the recorded box score exactly.
--   nba_player_onoff  seconds on court and points for/against while on; each player's seconds
--                     must be within a minute of his box-score minutes, and each side's totals must
--                     come to five players times the game's length and score.
--   nba_team_box      field goal and free throw attempts (equal to the players' recorded sums),
--                     offensive rebounds and turnovers, for possessions and pace.
-- Append-only, read like the box score.
create table public.nba_shots(
 game_id uuid not null,
 seq integer not null check (seq >= 0),
 athlete_id text not null,
 period integer not null check (period between 1 and 10),
 x integer check (x between 0 and 50),
 y integer check (y between 0 and 94),
 made boolean not null,
 three boolean not null,
 recorded_at timestamptz not null default now(),
 primary key(game_id, seq),
 check ((x is null) = (y is null)),
 foreign key(game_id, athlete_id) references public.nba_player_results(game_id, athlete_id));
create index nba_shots_athlete_idx on public.nba_shots(athlete_id);

create table public.nba_player_onoff(
 game_id uuid not null,
 athlete_id text not null,
 seconds integer not null check (seconds between 0 and 4200),
 team_pts integer not null check (team_pts between 0 and 250),
 opp_pts integer not null check (opp_pts between 0 and 250),
 recorded_at timestamptz not null default now(),
 primary key(game_id, athlete_id),
 foreign key(game_id, athlete_id) references public.nba_player_results(game_id, athlete_id));
create index nba_player_onoff_athlete_idx on public.nba_player_onoff(athlete_id);

create table public.nba_team_box(
 game_id uuid not null references public.nba_game_results(game_id),
 side text not null check (side in ('away','home')),
 periods integer not null check (periods between 4 and 10),
 fga integer not null check (fga between 0 and 200),
 fta integer not null check (fta between 0 and 150),
 oreb integer not null check (oreb between 0 and 80),
 tov integer not null check (tov between 0 and 80),
 recorded_at timestamptz not null default now(),
 primary key(game_id, side));

do $$ declare t text; begin
 foreach t in array array['nba_shots','nba_player_onoff','nba_team_box'] loop
  execute format('create trigger immutable_%1$s before update or delete on public.%1$s for each row execute function private.immutable()', t);
  execute format('alter table public.%s enable row level security', t);
  execute format('grant select on public.%s to anon, authenticated, service_role', t);
  execute format('create policy public_read on public.%s for select to anon, authenticated using (true)', t);
  execute format('create policy age_verified_account on public.%s as restrictive for all to authenticated using ((select private.age_member_allowed()))', t);
 end loop;
end $$;

-- Games with a part that did not add up (or was not ready), so the backfill waits before reading again.
create table private.nba_detail_checks(
 game_id uuid primary key references public.nba_games(id),
 detail text,
 checked_at timestamptz not null default now());
alter table private.nba_detail_checks enable row level security;
revoke all on private.nba_detail_checks from public, anon, authenticated;

-- p = {provider_id, periods, shots:[{seq, athlete_id, period, x, y, made, three}] | null,
--      onoff:[{athlete_id, seconds, team_pts, opp_pts}] | null, teams:[{side, fga, fta, oreb, tov}] | null}.
-- Returns {status, shots, onoff, teams}, each part RECORDED, MISMATCH, PENDING or MISSING.
create function private.record_nba_game_detail(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare g public.nba_games; res public.nba_game_results; np integer; secs integer; bad integer;
 s_shots text; s_onoff text; s_teams text;
begin
 select * into g from public.nba_games where provider_id = p->>'provider_id';
 if not found then return jsonb_build_object('status','UNKNOWN_GAME'); end if;
 select * into res from public.nba_game_results where game_id = g.id;
 if not found then return jsonb_build_object('status','PENDING'); end if;
 np := case when coalesce(p->>'periods','') ~ '^\d{1,2}$' then (p->>'periods')::int end;
 if np is null or np < 4 or np > 10 or (np > 4) <> res.overtime then
  insert into private.nba_detail_checks(game_id,detail,checked_at) values(g.id,'period count unreadable or disagrees with overtime',now())
  on conflict(game_id) do update set detail=excluded.detail, checked_at=now();
  return jsonb_build_object('status','MISMATCH');
 end if;
 secs := 2880 + 300 * (np - 4);

 -- Shots: needs the recorded shooting and 3-point attempts for every player who played.
 if exists (select 1 from public.nba_shots where game_id = g.id) then s_shots := 'RECORDED';
 elsif jsonb_typeof(p->'shots') is distinct from 'array' then s_shots := 'MISSING';
 elsif exists (select 1 from public.nba_player_results r where r.game_id = g.id and r.played and (
   not exists (select 1 from public.nba_player_shooting s where s.game_id = g.id and s.athlete_id = r.athlete_id)
   or not exists (select 1 from public.nba_player_three_attempts t where t.game_id = g.id and t.athlete_id = r.athlete_id))) then s_shots := 'PENDING';
 else
  with v as (
   select case when e->>'seq' ~ '^\d{1,6}$' then (e->>'seq')::int end seq, e->>'athlete_id' aid,
    case when e->>'period' ~ '^\d{1,2}$' then (e->>'period')::int end pe,
    case when e->>'x' ~ '^\d{1,2}$' then (e->>'x')::int end x, case when e->>'y' ~ '^\d{1,2}$' then (e->>'y')::int end y,
    jsonb_typeof(e->'x') xt, jsonb_typeof(e->'y') yt, e->'made' made, e->'three' three
   from jsonb_array_elements(p->'shots') e)
  select (select count(*) from v where seq is null or pe is null or pe > np or jsonb_typeof(made) <> 'boolean' or jsonb_typeof(three) <> 'boolean'
     or (xt = 'null') <> (yt = 'null') or (xt <> 'null' and (x is null or x > 50)) or (yt <> 'null' and (y is null or y > 94))
     or not exists (select 1 from public.nba_player_results r where r.game_id = g.id and r.athlete_id = v.aid and r.played))
   + (select count(*) - count(distinct seq) from v)
   + (select count(*) from public.nba_player_results r
      join public.nba_player_shooting s on s.game_id = r.game_id and s.athlete_id = r.athlete_id
      join public.nba_player_three_attempts t on t.game_id = r.game_id and t.athlete_id = r.athlete_id
      left join lateral (select count(*) n, count(*) filter (where made = 'true') m, count(*) filter (where three = 'true') tn,
        count(*) filter (where three = 'true' and made = 'true') tm from v where v.aid = r.athlete_id) c on true
      where r.game_id = g.id and r.played and (c.n <> s.fga or c.m <> s.fgm or c.tn <> t.attempts or c.tm <> r.threes))
  into bad;
  if bad > 0 then s_shots := 'MISMATCH';
  else
   insert into public.nba_shots(game_id, seq, athlete_id, period, x, y, made, three)
   select g.id, (e->>'seq')::int, e->>'athlete_id', (e->>'period')::int,
    case when jsonb_typeof(e->'x') = 'number' then (e->>'x')::int end, case when jsonb_typeof(e->'y') = 'number' then (e->>'y')::int end,
    (e->>'made')::boolean, (e->>'three')::boolean
   from jsonb_array_elements(p->'shots') e;
   s_shots := 'RECORDED';
  end if;
 end if;

 -- On/off: every player who played, within a minute of his minutes; sides add up to 5x length and score.
 if exists (select 1 from public.nba_player_onoff where game_id = g.id) then s_onoff := 'RECORDED';
 elsif jsonb_typeof(p->'onoff') is distinct from 'array' then s_onoff := 'MISSING';
 else
  with v as (
   select e->>'athlete_id' aid, case when e->>'seconds' ~ '^\d{1,4}$' then (e->>'seconds')::int end sec,
    case when e->>'team_pts' ~ '^\d{1,3}$' then (e->>'team_pts')::int end tp, case when e->>'opp_pts' ~ '^\d{1,3}$' then (e->>'opp_pts')::int end op
   from jsonb_array_elements(p->'onoff') e),
  j as (select r.side, r.played, r.minutes, v.* from public.nba_player_results r left join v on v.aid = r.athlete_id where r.game_id = g.id)
  select (select count(*) from j where played and (sec is null or tp is null or op is null or minutes is null or abs(sec - 60 * minutes) > 60 or sec > 4200 or tp > 250 or op > 250))
   + (select count(*) from j where not played and coalesce(sec, 0) <> 0)
   + (select count(*) - count(distinct aid) from v)
   + (select count(*) from v where not exists (select 1 from public.nba_player_results r where r.game_id = g.id and r.athlete_id = v.aid))
   + (select count(*) from (select side, sum(sec) s, sum(tp) t, sum(op) o from j where played group by side) x
      where x.s <> 5 * secs or x.t <> 5 * (case when x.side = 'away' then res.away_score else res.home_score end)
       or x.o <> 5 * (case when x.side = 'away' then res.home_score else res.away_score end))
  into bad;
  if bad > 0 then s_onoff := 'MISMATCH';
  else
   insert into public.nba_player_onoff(game_id, athlete_id, seconds, team_pts, opp_pts)
   select g.id, r.athlete_id, (e->>'seconds')::int, (e->>'team_pts')::int, (e->>'opp_pts')::int
   from public.nba_player_results r
   join lateral (select x as e from jsonb_array_elements(p->'onoff') x where x->>'athlete_id' = r.athlete_id limit 1) j on true
   where r.game_id = g.id and r.played;
   s_onoff := 'RECORDED';
  end if;
 end if;

 -- Team box: one row a side; attempts equal the players' recorded shooting.
 if exists (select 1 from public.nba_team_box where game_id = g.id) then s_teams := 'RECORDED';
 elsif jsonb_typeof(p->'teams') is distinct from 'array' then s_teams := 'MISSING';
 elsif exists (select 1 from public.nba_player_results r where r.game_id = g.id and r.played
   and not exists (select 1 from public.nba_player_shooting s where s.game_id = g.id and s.athlete_id = r.athlete_id)) then s_teams := 'PENDING';
 else
  with v as (
   select e->>'side' side, case when e->>'fga' ~ '^\d{1,3}$' then (e->>'fga')::int end fga, case when e->>'fta' ~ '^\d{1,3}$' then (e->>'fta')::int end fta,
    case when e->>'oreb' ~ '^\d{1,2}$' then (e->>'oreb')::int end oreb, case when e->>'tov' ~ '^\d{1,2}$' then (e->>'tov')::int end tov
   from jsonb_array_elements(p->'teams') e),
  sums as (select r.side, sum(s.fga)::int fga, sum(s.fta)::int fta from public.nba_player_results r
   join public.nba_player_shooting s on s.game_id = r.game_id and s.athlete_id = r.athlete_id where r.game_id = g.id group by r.side)
  select case when (select count(*) from v) <> 2 or (select count(distinct side) from v where side in ('away','home')) <> 2 then 1 else 0 end
   + (select count(*) from v left join sums using (side) where v.fga is distinct from sums.fga or v.fta is distinct from sums.fta
      or v.oreb is null or v.tov is null or v.fga > 200 or v.fta > 150)
  into bad;
  if bad > 0 then s_teams := 'MISMATCH';
  else
   insert into public.nba_team_box(game_id, side, periods, fga, fta, oreb, tov)
   select g.id, e->>'side', np, (e->>'fga')::int, (e->>'fta')::int, (e->>'oreb')::int, (e->>'tov')::int
   from jsonb_array_elements(p->'teams') e;
   s_teams := 'RECORDED';
  end if;
 end if;

 if s_shots = 'RECORDED' and s_onoff = 'RECORDED' and s_teams = 'RECORDED' then
  delete from private.nba_detail_checks where game_id = g.id;
 else
  insert into private.nba_detail_checks(game_id,detail,checked_at)
  values(g.id, format('shots %s, onoff %s, teams %s', s_shots, s_onoff, s_teams), now())
  on conflict(game_id) do update set detail=excluded.detail, checked_at=now();
 end if;
 return jsonb_build_object('status', case when s_shots = 'RECORDED' and s_onoff = 'RECORDED' and s_teams = 'RECORDED' then 'RECORDED' else 'PARTIAL' end,
  'shots', s_shots, 'onoff', s_onoff, 'teams', s_teams);
end $$;
create function public.record_nba_game_detail(p jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select private.record_nba_game_detail(p) $$;

-- Recorded games missing any part, newest first; a game with a failed part is retried after 12 hours.
create function private.nba_game_detail_missing(p_limit integer) returns table(id uuid, provider_id text, away_team text, home_team text, tipoff timestamptz)
language sql stable security definer set search_path='' as $$
 select g.id, g.provider_id, g.away_team, g.home_team, g.tipoff from public.nba_game_results r join public.nba_games g on g.id = r.game_id
 where (not exists (select 1 from public.nba_shots s where s.game_id = r.game_id)
   or not exists (select 1 from public.nba_player_onoff o where o.game_id = r.game_id)
   or not exists (select 1 from public.nba_team_box t where t.game_id = r.game_id))
  and not exists (select 1 from private.nba_detail_checks c where c.game_id = r.game_id and c.checked_at > now() - interval '12 hours')
 order by g.tipoff desc limit greatest(0, least(p_limit, 30))
$$;
create function public.nba_game_detail_missing(p_limit integer) returns table(id uuid, provider_id text, away_team text, home_team text, tipoff timestamptz)
language sql security invoker set search_path='' as $$ select * from private.nba_game_detail_missing(p_limit) $$;
revoke all on function private.record_nba_game_detail(jsonb), public.record_nba_game_detail(jsonb),
 private.nba_game_detail_missing(integer), public.nba_game_detail_missing(integer) from public, anon, authenticated;
grant execute on function private.record_nba_game_detail(jsonb), public.record_nba_game_detail(jsonb),
 private.nba_game_detail_missing(integer), public.nba_game_detail_missing(integer) to service_role;

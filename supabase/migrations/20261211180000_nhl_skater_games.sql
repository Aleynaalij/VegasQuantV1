-- NHL skater box scores (shots, ice time, position) for the goal-scorer projection.
-- Read from the ESPN summary already stored as each recorded final's source evidence. The results
-- payload, its fingerprint and record_sport_result are unchanged: no recorded final is re-checked
-- or moved to CONFLICT by this. Rows follow the recorded final; readers still require FINAL.
create table public.nhl_skater_games (
  game_id uuid not null references public.sports_games(id) on delete cascade,
  athlete_id text not null check (athlete_id ~ '^\d+$'),
  player text not null check (length(btrim(player)) between 2 and 60),
  team_id text not null check (team_id ~ '^\d+$'),
  position text not null check (position in ('F','D')),
  toi integer not null check (toi between 0 and 4800),
  pp_toi integer not null check (pp_toi between 0 and 4800),
  shots integer not null check (shots between 0 and 40),
  goals integer not null check (goals between 0 and 10),
  primary key (game_id, athlete_id)
);
create index nhl_skater_games_team on public.nhl_skater_games(team_id);
alter table public.nhl_skater_games enable row level security;
revoke all on public.nhl_skater_games from public,anon,authenticated,service_role;
grant select on public.nhl_skater_games to anon,authenticated;
create policy member_read on public.nhl_skater_games for select to anon,authenticated
  using ((select private.has_membership()));
create policy age_verified_account on public.nhl_skater_games as restrictive for select to authenticated
  using ((select private.age_member_allowed()));

-- "mm:ss" to seconds; anything else is null so the row is skipped, never guessed.
create function private.nhl_clock(v text) returns integer language sql immutable set search_path='' as $$
  select case when v ~ '^\d{1,3}:[0-5]\d$' then split_part(v,':',1)::int*60+split_part(v,':',2)::int end
$$;

-- Skaters who took the ice in one stored ESPN summary. Goalies, scratches and malformed rows are
-- skipped; a summary without the expected keys yields nothing.
create function private.nhl_skater_rows(p_game uuid, body jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
  insert into public.nhl_skater_games(game_id,athlete_id,player,team_id,position,toi,pp_toi,shots,goals)
  select p_game, x.aid, x.nm, x.team_id, x.pos, x.toi, x.pp, x.shots, x.goals
  from (
    select a->'athlete'->>'id' aid, btrim(a->'athlete'->>'displayName') nm, t->'team'->>'id' team_id,
      case st->>'name' when 'forwards' then 'F' else 'D' end pos,
      private.nhl_clock(a->'stats'->>(array_position(k,'timeOnIce')-1)) toi,
      private.nhl_clock(a->'stats'->>(array_position(k,'powerPlayTimeOnIce')-1)) pp,
      case when a->'stats'->>(array_position(k,'shotsTotal')-1) ~ '^\d{1,2}$' then (a->'stats'->>(array_position(k,'shotsTotal')-1))::int end shots,
      case when a->'stats'->>(array_position(k,'goals')-1) ~ '^\d$' then (a->'stats'->>(array_position(k,'goals')-1))::int end goals
    from jsonb_array_elements(case when jsonb_typeof(body->'boxscore'->'players')='array' then body->'boxscore'->'players' else '[]' end) t
    cross join lateral jsonb_array_elements(case when jsonb_typeof(t->'statistics')='array' then t->'statistics' else '[]' end) st
    cross join lateral (select array(select jsonb_array_elements_text(case when jsonb_typeof(st->'keys')='array' then st->'keys' else '[]' end)) k) kk
    cross join lateral jsonb_array_elements(case when jsonb_typeof(st->'athletes')='array' then st->'athletes' else '[]' end) a
    where st->>'name' in ('forwards','defenses') and jsonb_typeof(a->'stats')='array' and jsonb_array_length(a->'stats')>0
  ) x
  where x.aid ~ '^\d+$' and x.team_id ~ '^\d+$' and length(coalesce(x.nm,'')) between 2 and 60
    and x.toi between 1 and 4800 and x.pp between 0 and x.toi and x.shots is not null and x.goals is not null
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function private.nhl_clock(text), private.nhl_skater_rows(uuid,jsonb) from public,anon,authenticated;

-- A recorded NHL final adds its skaters. A malformed summary must never block the final itself.
create function private.nhl_skater_games_on_result() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists (select 1 from public.sports_games where id=new.game_id and sport='nhl') then
    begin
      perform private.nhl_skater_rows(new.game_id, (select body::jsonb from private.sports_sources where id=new.source_id));
    exception when others then
      raise warning 'nhl_skater_rows skipped for %: %', new.game_id, sqlerrm;
    end;
  end if;
  return new;
end $$;
revoke all on function private.nhl_skater_games_on_result() from public,anon,authenticated;
create trigger nhl_skater_games_on_result after insert on public.sports_results
  for each row execute function private.nhl_skater_games_on_result();

-- Backfill every NHL final already recorded.
do $$
declare r record;
begin
  for r in select sr.game_id, s.body from public.sports_results sr
    join public.sports_games g on g.id=sr.game_id and g.sport='nhl'
    join private.sports_sources s on s.id=sr.source_id loop
    begin
      perform private.nhl_skater_rows(r.game_id, r.body::jsonb);
    exception when others then
      raise warning 'nhl_skater_rows backfill skipped for %: %', r.game_id, sqlerrm;
    end;
  end loop;
end $$;

-- Projection inputs for NHL games starting in the next p_hours: each skater's season with tonight's
-- team (FINAL games only), the league's per-position rates and each team's goals against. Security
-- invoker: the member and age RLS on nhl_skater_games, sports_results and sports_games decides.
create function public.nhl_projection_inputs(p_hours integer default 36) returns jsonb
language sql stable security invoker set search_path='' as $$
 with upcoming as (
  select g.id, (g.payload->>'season')::int season, g.payload->'away'->>'provider_id' away, g.payload->'home'->>'provider_id' home
  from public.sports_games g
  where g.sport='nhl' and g.start_time>now() and g.start_time<=now()+make_interval(hours=>least(greatest(p_hours,1),72))),
 played as (
  select s.*, g.start_time, (g.payload->>'season')::int season, g.payload->'away'->>'provider_id' away, g.payload->'home'->>'provider_id' home
  from public.nhl_skater_games s join public.sports_games g on g.id=s.game_id
  join public.sports_result_progress rp on rp.game_id=s.game_id and rp.status='FINAL'),
 seasons as (select distinct season from upcoming),
 league as (
  select position, sum(toi)::bigint toi, sum(shots)::bigint shots, sum(goals)::bigint goals
  from played where season in (select season from seasons) group by position),
 team_games as (
  select distinct game_id, season, away, home from played where season in (select season from seasons)),
 goals_for as (
  select game_id, team_id, sum(goals)::int gf from played where season in (select season from seasons) group by game_id, team_id),
 ga as (
  select t.team, count(*)::int gp, coalesce(sum(f.gf),0)::int ga
  from team_games tg cross join lateral (values (tg.away, tg.home), (tg.home, tg.away)) t(team, opp)
  left join goals_for f on f.game_id=tg.game_id and f.team_id=t.opp
  group by t.team),
 skaters as (
  select u.id game_id, p.athlete_id, max(p.player) player, p.team_id, max(p.position) position,
   count(*)::int gp, sum(p.toi)::int toi, sum(p.pp_toi)::int pp_toi, sum(p.shots)::int shots, sum(p.goals)::int goals,
   (select round(avg(l.toi))::int from (select x.toi from played x where x.athlete_id=p.athlete_id and x.team_id=p.team_id and x.season=u.season order by x.start_time desc limit 5) l) l5_toi
  from upcoming u join played p on p.season=u.season and p.team_id in (u.away,u.home)
  group by u.id, u.season, p.athlete_id, p.team_id)
 select jsonb_build_object(
  'league', coalesce((select jsonb_object_agg(position, jsonb_build_object('toi',toi,'shots',shots,'goals',goals)) from league),'{}'),
  'teams', coalesce((select jsonb_object_agg(team, jsonb_build_object('gp',gp,'ga',ga)) from ga),'{}'),
  'games', coalesce((select jsonb_agg(jsonb_build_object('game_id',id,'away',away,'home',home)) from upcoming),'[]'),
  'skaters', coalesce((select jsonb_agg(to_jsonb(s) order by s.game_id, s.toi desc) from skaters s),'[]'))
$$;
revoke all on function public.nhl_projection_inputs(integer) from public;
grant execute on function public.nhl_projection_inputs(integer) to anon, authenticated;

-- Latest successful, game-scoped FanDuel scorer response. Empty membership is authoritative.
create table public.nhl_scorer_snapshots (
  game_id uuid primary key references public.sports_games(id),
  retrieved_at timestamptz not null,
  quote_fingerprints text[] not null
);
alter table public.nhl_scorer_snapshots enable row level security;
revoke all on public.nhl_scorer_snapshots from public,anon,authenticated,service_role;
grant select on public.nhl_scorer_snapshots to anon,authenticated;
create policy member_read on public.nhl_scorer_snapshots for select to anon,authenticated
  using ((select private.has_membership()));
create policy age_verified_account on public.nhl_scorer_snapshots as restrictive for select to authenticated
  using ((select private.age_member_allowed()));

-- Record membership in the same transaction as the validated quote ingest.
create function public.ingest_nhl_scorer_snapshot(p_game uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  receipt timestamptz := (p->'source'->>'retrieved_at')::timestamptz;
  new_fingerprints text[];
  ingested jsonb;
begin
  if p->>'sport' is distinct from 'nhl' or receipt is null
    or not exists (select 1 from public.sports_games where id=p_game and sport='nhl' and start_time>now())
    or exists (select 1 from jsonb_array_elements(coalesce(p->'markets','[]'::jsonb)) q
               where q->>'game_id' is distinct from p_game::text)
  then raise exception 'Invalid NHL scorer snapshot'; end if;
  ingested := private.ingest_sports(p);
  select coalesce(array_agg(distinct encode(sha256(convert_to((q-'id'-'source')::text,'UTF8')),'hex')),'{}'::text[])
    into new_fingerprints
  from jsonb_array_elements(coalesce(p->'markets','[]'::jsonb)) q
  where q->>'market'='player_goal_scorer_anytime' and q->>'book'='FanDuel';

  insert into public.nhl_scorer_snapshots as s(game_id,retrieved_at,quote_fingerprints)
    values (p_game,receipt,new_fingerprints)
    on conflict(game_id) do update set retrieved_at=excluded.retrieved_at,
      quote_fingerprints=case when s.retrieved_at=excluded.retrieved_at
        and not (s.quote_fingerprints @> excluded.quote_fingerprints and excluded.quote_fingerprints @> s.quote_fingerprints)
        then '{}'::text[] else excluded.quote_fingerprints end
    where s.retrieved_at<excluded.retrieved_at or
          (s.retrieved_at=excluded.retrieved_at and cardinality(s.quote_fingerprints)>0);
  return ingested;
end $$;
revoke all on function public.ingest_nhl_scorer_snapshot(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ingest_nhl_scorer_snapshot(uuid,jsonb) to service_role;

-- NHL anytime goal scorer research: for each player FanDuel prices to score in an NHL game in the
-- next p_hours, his latest price and his recorded season (games, games with a goal, goals, last 10,
-- average time on ice). Reads only recorded results and stored quotes. Security invoker: the
-- member-only RLS on sports_markets and sports_results decides who sees rows.
create or replace function public.nhl_scorer_board(p_hours integer default 36) returns jsonb
language sql stable security invoker set search_path='' as $$
 with upcoming as (
  select g.id, g.provider_id, g.start_time, g.payload->'away' away, g.payload->'home' home, (g.payload->>'season')::int season
  from public.sports_games g
  where g.sport = 'nhl' and g.start_time > now() and g.start_time <= now() + make_interval(hours => least(greatest(p_hours, 1), 72))),
 price as (
  select distinct on (m.game_id, lower(regexp_replace(m.payload->>'player', '[^A-Za-z]', '', 'g')))
   m.game_id, m.payload->>'player' player, lower(regexp_replace(m.payload->>'player', '[^A-Za-z]', '', 'g')) k,
   (m.payload->>'odds')::int odds, m.observed_at,
   m.expires_at, coalesce(m.fingerprint=any(s.quote_fingerprints),false) in_latest_snapshot
  from public.sports_markets m join upcoming u on u.id = m.game_id
  left join public.nhl_scorer_snapshots s on s.game_id=m.game_id
  where m.payload->>'market' = 'player_goal_scorer_anytime' and m.payload->>'book' = 'FanDuel'
   and m.payload->>'odds' ~ '^-?\d{3,5}$'
  order by m.game_id, lower(regexp_replace(m.payload->>'player', '[^A-Za-z]', '', 'g')), (coalesce(m.fingerprint=any(s.quote_fingerprints),false)) desc, m.observed_at desc, m.fingerprint),
 lines as (
  select lower(regexp_replace(p->>'player', '[^A-Za-z]', '', 'g')) k, p->>'athlete_id' athlete_id,
   case when p->>'side' = 'away' then g.payload->'away'->>'provider_id' else g.payload->'home'->>'provider_id' end team_id,
   (g.payload->>'season')::int season, g.start_time, (p->>'goals')::int goals, (p->>'seconds')::int secs
  -- FINAL only: a corrected or retracted final keeps its original row but moves to CONFLICT.
  from public.sports_results r join public.sports_games g on g.id = r.game_id
  join public.sports_result_progress rp on rp.game_id = r.game_id and rp.status = 'FINAL'
  cross join lateral jsonb_array_elements(r.payload->'players') p
  where g.sport = 'nhl' and (p->>'played')::boolean and p->>'goals' ~ '^\d+$'),
 rows as (
  select u.id game_id, u.start_time, u.away->>'abbreviation' away, u.home->>'abbreviation' home, pr.player, pr.odds, pr.observed_at, pr.expires_at, pr.in_latest_snapshot,
   s.athlete_id, s.team_abbr, s.gp, s.scored, s.goals, s.l10_gp, s.l10_scored, s.toi
  from price pr join upcoming u on u.id = pr.game_id
  left join lateral (
   select max(l.athlete_id) athlete_id,
    max(case when l.team_id = u.away->>'provider_id' then u.away->>'abbreviation' else u.home->>'abbreviation' end) team_abbr,
    count(*)::int gp, count(*) filter (where l.goals > 0)::int scored, coalesce(sum(l.goals), 0)::int goals,
    (select count(*)::int from (select 1 from lines x where x.k = pr.k and x.season = u.season and x.team_id in (u.away->>'provider_id', u.home->>'provider_id') order by x.start_time desc limit 10) a) l10_gp,
    (select count(*) filter (where y.goals > 0)::int from (select x.goals from lines x where x.k = pr.k and x.season = u.season and x.team_id in (u.away->>'provider_id', u.home->>'provider_id') order by x.start_time desc limit 10) y) l10_scored,
    round(avg(l.secs) / 60.0, 1) toi
   from lines l
   where l.k = pr.k and l.season = u.season and l.team_id in (u.away->>'provider_id', u.home->>'provider_id')) s on true)
 select coalesce(jsonb_agg(to_jsonb(rows) order by start_time, odds), '[]'::jsonb) from rows
$$;
revoke all on function public.nhl_scorer_board(integer) from public;
grant execute on function public.nhl_scorer_board(integer) to anon, authenticated;

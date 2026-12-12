-- Home headlines (Mike, Dec 12): a rotating hero on Home with big games, upsets and top matchups.
-- Nothing publishes itself. A job drafts candidates from data already on file (final box scores,
-- final scores with FanDuel's closing price, team records); an MFA-verified admin approves, edits
-- or rejects each one, and can write a headline of their own with a required source link. Home
-- reads approved headlines only, until each one's publish_until.

create table private.home_headlines (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('big_game', 'result', 'matchup', 'custom')),
  sport text not null check (sport in ('nba', 'nhl', 'ncaab', 'soccer', 'nfl', 'other')),
  status text not null default 'draft' check (status in ('draft', 'approved', 'rejected')),
  headline text not null check (char_length(btrim(headline)) between 8 and 90),
  dek text check (dek is null or char_length(dek) <= 160),
  player text check (player is null or char_length(player) <= 60),
  -- ESPN athlete id: Home shows the ESPN headshot for it.
  athlete_id text check (athlete_id is null or athlete_id ~ '^\d{1,12}$'),
  team_abbr text check (team_abbr is null or team_abbr ~ '^[A-Za-z0-9]{1,6}$'),
  opp_abbr text check (opp_abbr is null or opp_abbr ~ '^[A-Za-z0-9]{1,6}$'),
  game_id uuid,
  -- In-app path only: a headline never links off-site from Home.
  link text check (link is null or link ~ '^/[A-Za-z0-9/_?=&-]{0,120}$'),
  source_url text check (source_url is null or source_url ~ '^https://\S{4,250}$'),
  facts jsonb not null default '{}'::jsonb,
  dedupe_key text unique,
  rank integer not null default 0,
  event_at timestamptz,
  publish_until timestamptz not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  -- A headline written by hand must say where its facts come from.
  constraint home_headlines_custom_source check (kind <> 'custom' or source_url is not null),
  constraint home_headlines_reviewed check (status = 'draft' or (reviewed_by is not null and reviewed_at is not null))
);
create index home_headlines_live on private.home_headlines (status, publish_until desc);
alter table private.home_headlines enable row level security;
revoke all on private.home_headlines from public, anon, authenticated;

-- Candidates from the last 36 hours of finals and the next 36 hours of schedule. Re-running is
-- safe: each candidate has a dedupe key, and one already drafted, approved or rejected is kept.
create function private.draft_home_headlines(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = '' as $$
declare inserted integer;
begin
  with params as (select p_now as t, interval '36 hours' as back, interval '36 hours' as ahead),
  nba_season as (select max(season) s from public.nba_games),
  nba_fin as (
    select g.* from public.nba_games g, params p
    where g.status ~* 'FINAL' and g.tipoff between p.t - p.back and p.t
      and g.home_score is not null and g.away_score is not null),
  nba_avg as (
    select r.athlete_id, avg(r.points)::numeric avg_pts, count(*) n
    from public.nba_player_results r join public.nba_games g on g.id = r.game_id, params p, nba_season s
    where r.played and g.season = s.s and g.tipoff < p.t - p.back
    group by 1),
  nba_line as (
    select r.athlete_id, r.player, r.points, r.rebounds, r.assists, g.id game_id, g.tipoff,
      case when r.side = 'home' then g.home_abbreviation else g.away_abbreviation end team,
      case when r.side = 'home' then g.away_abbreviation else g.home_abbreviation end opp,
      case when r.side = 'home' then g.home_score else g.away_score end us,
      case when r.side = 'home' then g.away_score else g.home_score end them,
      a.avg_pts, coalesce(a.n, 0) n,
      (r.points >= 10 and r.rebounds >= 10 and r.assists >= 10) triple
    from public.nba_player_results r join nba_fin g on g.id = r.game_id
    left join nba_avg a on a.athlete_id = r.athlete_id
    where r.played and r.athlete_id ~ '^\d{1,12}$'),
  -- 40 points, a triple-double, or 30+ that is 12 over the player's season average.
  nba_big as (
    select 'big_game'::text kind, 'nba'::text sport,
      case when triple then format('%s triple-double: %s-%s-%s vs %s', player, points, rebounds, assists, opp)
           else format('%s scores %s %s %s', player, points,
             case when us > them then 'in win over' else 'in loss to' end, opp) end headline,
      format('Final: %s %s, %s %s · %s reb, %s ast%s', team, us, opp, them, rebounds, assists,
        case when n >= 5 then format(' · averaging %s', round(avg_pts, 1)) else '' end) dek,
      player, athlete_id, team team_abbr, opp opp_abbr, game_id, '/nba'::text link,
      jsonb_build_object('points', points, 'rebounds', rebounds, 'assists', assists,
        'avg_points', round(avg_pts, 1), 'games', n) facts,
      'nba:big:' || game_id || ':' || athlete_id dedupe_key, points rank,
      tipoff event_at, tipoff + interval '48 hours' publish_until
    from nba_line
    where points >= 40 or triple or (points >= 30 and n >= 5 and points >= avg_pts + 12)),
  fin as (
    select g.id, g.sport, g.start_time, g.payload,
      (g.payload->>'home_score')::int hs, (g.payload->>'away_score')::int aws
    from public.sports_games g, params p
    where g.sport in ('nhl', 'ncaab', 'soccer') and (g.payload->>'completed')::boolean
      and g.start_time between p.t - p.back and p.t
      and g.payload->>'home_score' ~ '^\d{1,3}$' and g.payload->>'away_score' ~ '^\d{1,3}$'),
  -- NHL hat tricks; the skater's team is the side whose ESPN id matches his team id.
  nhl_side as (
    select s.*, f.id fid, f.start_time, f.hs, f.aws, f.payload,
      case when s.team_id = f.payload->'home'->>'provider_id' then 'home'
           when s.team_id = f.payload->'away'->>'provider_id' then 'away' end side
    from public.nhl_skater_games s join fin f on f.id = s.game_id and f.sport = 'nhl'
    where s.goals >= 3 and s.athlete_id ~ '^\d{1,12}$'),
  nhl_big as (
    select 'big_game'::text kind, 'nhl'::text sport,
      format('Hat trick: %s scores %s %s %s', player, goals,
        case when (side = 'home') = (hs > aws) then 'in win over' else 'in loss to' end,
        payload->(case when side = 'home' then 'away' else 'home' end)->>'abbreviation') headline,
      format('Final: %s %s, %s %s · %s shots', payload->(side)->>'abbreviation',
        case when side = 'home' then hs else aws end,
        payload->(case when side = 'home' then 'away' else 'home' end)->>'abbreviation',
        case when side = 'home' then aws else hs end, shots) dek,
      player, athlete_id, payload->(side)->>'abbreviation' team_abbr,
      payload->(case when side = 'home' then 'away' else 'home' end)->>'abbreviation' opp_abbr,
      fid game_id, '/nhl'::text link, jsonb_build_object('goals', goals, 'shots', shots) facts,
      'nhl:big:' || fid || ':' || athlete_id dedupe_key, 40 + goals rank,
      start_time event_at, start_time + interval '48 hours' publish_until
    from nhl_side where side is not null and hs <> aws),
  -- Upsets: the winner's last FanDuel moneyline before the start paid +150 or more.
  closing as (
    select f.*, w.side win_side, w.side_lost lose_side,
      (select (m.payload->>'odds')::int from public.sports_markets m
        where m.game_id = f.id and m.payload->>'market' = 'h2h' and m.payload->>'book' = 'FanDuel'
          and m.payload->>'side' = w.side and m.payload->>'odds' ~ '^[+-]?\d{3,5}$'
          and m.observed_at <= f.start_time
        order by m.observed_at desc limit 1) price
    from fin f cross join lateral (
      select case when f.hs > f.aws then 'home' when f.aws > f.hs then 'away' end side,
             case when f.hs > f.aws then 'away' when f.aws > f.hs then 'home' end side_lost) w
    where w.side is not null),
  upsets as (
    select 'result'::text kind, sport,
      format('Upset: %s beat %s %s-%s', payload->(win_side)->>'short_name',
        payload->(lose_side)->>'short_name', greatest(hs, aws), least(hs, aws)) headline,
      format('%s closed at +%s at FanDuel.', payload->(win_side)->>'name', price) dek,
      null::text player, null::text athlete_id, payload->(win_side)->>'abbreviation' team_abbr,
      payload->(lose_side)->>'abbreviation' opp_abbr, id game_id, '/' || sport link,
      jsonb_build_object('price', price, 'team_id', payload->(win_side)->>'provider_id',
        'opp_id', payload->(lose_side)->>'provider_id') facts,
      sport || ':upset:' || id dedupe_key, 20 + price / 10 rank,
      start_time event_at, start_time + interval '36 hours' publish_until
    from closing where price >= 150),
  -- The next 36 hours' NBA game between the two best records (each .600 or better, 10+ games).
  nba_rec as (
    select team, count(*) filter (where won) w, count(*) n from (
      select home_abbreviation team, home_score > away_score won from public.nba_games, nba_season s
        where status ~* 'FINAL' and season = s.s and home_score is not null and away_score is not null
      union all
      select away_abbreviation, away_score > home_score from public.nba_games, nba_season s
        where status ~* 'FINAL' and season = s.s and home_score is not null and away_score is not null) x
    group by 1),
  nba_match as (
    select 'matchup'::text kind, 'nba'::text sport,
      format('Big matchup: %s at %s', g.away_team, g.home_team) headline,
      format('%s ET%s', to_char(g.tipoff at time zone 'America/New_York', 'Dy FMHH12:MI AM'),
        coalesce(' · ' || g.venue, '')) dek,
      null::text player, null::text athlete_id, g.home_abbreviation team_abbr, g.away_abbreviation opp_abbr,
      g.id game_id, '/nba'::text link,
      jsonb_build_object('home_wins', h.w, 'home_games', h.n, 'away_wins', a.w, 'away_games', a.n) facts,
      'nba:matchup:' || g.id dedupe_key, (100 * least(h.w::numeric / h.n, a.w::numeric / a.n))::int rank,
      g.tipoff event_at, g.tipoff publish_until
    from public.nba_games g
      join nba_rec h on h.team = g.home_abbreviation
      join nba_rec a on a.team = g.away_abbreviation, params p
    where g.tipoff between p.t and p.t + p.ahead and not g.tipoff_tbd
      and g.status !~* 'FINAL|POSTPON|CANCEL|PROGRESS'
      and h.n >= 10 and a.n >= 10 and h.w::numeric / h.n >= 0.6 and a.w::numeric / a.n >= 0.6),
  candidates as (
    (select * from nba_big order by rank desc limit 3)
    union all (select * from nhl_big order by rank desc limit 2)
    union all (select * from upsets order by rank desc limit 3)
    union all (select * from nba_match order by rank desc limit 1))
  insert into private.home_headlines (kind, sport, headline, dek, player, athlete_id, team_abbr, opp_abbr,
    game_id, link, facts, dedupe_key, rank, event_at, publish_until)
  select c.kind, c.sport, left(c.headline, 90), left(c.dek, 160), c.player, c.athlete_id,
    nullif(c.team_abbr, ''), nullif(c.opp_abbr, ''), c.game_id, c.link, c.facts, c.dedupe_key, c.rank,
    c.event_at, c.publish_until
  from candidates c, params p
  where c.publish_until > p.t and char_length(c.headline) >= 8
    and (c.team_abbr is null or c.team_abbr ~ '^[A-Za-z0-9]{1,6}$')
    and (c.opp_abbr is null or c.opp_abbr ~ '^[A-Za-z0-9]{1,6}$')
  on conflict (dedupe_key) do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end $$;
revoke all on function private.draft_home_headlines(timestamptz) from public, anon, authenticated;

create function private.require_headline_admin() returns uuid language plpgsql stable security definer
set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(private.is_admin(), false) or not coalesce(private.age_member_allowed(), false) then
    raise exception 'Verified admin access required' using errcode = '42501';
  end if;
  return auth.uid();
end $$;
revoke all on function private.require_headline_admin() from public, anon, authenticated;

-- Home: approved headlines still inside their window, best first. Safe fields only.
create function public.home_headlines() returns jsonb language sql stable security definer
set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'kind', h.kind, 'sport', h.sport,
    'headline', h.headline, 'dek', h.dek, 'player', h.player, 'athlete_id', h.athlete_id,
    'team_abbr', h.team_abbr, 'opp_abbr', h.opp_abbr, 'link', h.link, 'source_url', h.source_url,
    'team_id', h.facts->>'team_id', 'opp_id', h.facts->>'opp_id', 'event_at', h.event_at)
    order by h.rank desc, h.reviewed_at desc), '[]'::jsonb)
  from (select * from private.home_headlines
    where status = 'approved' and publish_until > now()
    order by rank desc, reviewed_at desc limit 6) h
$$;
revoke all on function public.home_headlines() from public;
grant execute on function public.home_headlines() to anon, authenticated;

-- Admin queue: drafts still in their window, everything live, and the last 20 rejected.
create function public.headline_queue() returns jsonb language plpgsql stable security definer
set search_path = '' as $$
begin
  perform private.require_headline_admin();
  return coalesce((select jsonb_agg(to_jsonb(h) - 'created_by' - 'reviewed_by' order by
      case h.status when 'draft' then 0 when 'approved' then 1 else 2 end, h.rank desc, h.created_at desc)
    from (
      select * from private.home_headlines where status in ('draft', 'approved') and publish_until > now()
      union all
      (select * from private.home_headlines where status = 'rejected' order by reviewed_at desc limit 20)) h), '[]'::jsonb);
end $$;

-- Approve (optionally with an edited headline and dek), reject, or take a live one down.
create function public.headline_review(p_id uuid, p_action text, p_headline text default null, p_dek text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_headline_admin(); rec private.home_headlines;
begin
  if p_action not in ('approve', 'reject') then
    raise exception 'Unknown action' using errcode = '22023';
  end if;
  update private.home_headlines set
    status = case when p_action = 'approve' then 'approved' else 'rejected' end,
    headline = case when p_action = 'approve' and nullif(btrim(p_headline), '') is not null then btrim(p_headline) else headline end,
    dek = case when p_action = 'approve' and p_dek is not null then nullif(btrim(p_dek), '') else dek end,
    reviewed_by = uid, reviewed_at = now()
  where id = p_id and (p_action = 'reject' or publish_until > now())
  returning * into rec;
  if rec.id is null then
    raise exception 'Headline not found or past its window' using errcode = 'P0002';
  end if;
  return to_jsonb(rec) - 'created_by' - 'reviewed_by';
end $$;

-- A hand-written headline goes into the queue as a draft like any other: it still needs approval.
create function public.headline_create(p jsonb) returns jsonb language plpgsql security definer
set search_path = '' as $$
declare uid uuid := private.require_headline_admin(); rec private.home_headlines; hours integer;
begin
  hours := coalesce(nullif(p->>'hours', '')::integer, 24);
  if hours < 1 or hours > 168 then
    raise exception 'A headline can run between 1 hour and 7 days' using errcode = '22023';
  end if;
  insert into private.home_headlines (kind, sport, headline, dek, link, source_url, publish_until, created_by, rank)
  values ('custom', coalesce(nullif(p->>'sport', ''), 'other'), btrim(p->>'headline'), nullif(btrim(p->>'dek'), ''),
    nullif(btrim(p->>'link'), ''), nullif(btrim(p->>'source_url'), ''), now() + make_interval(hours => hours), uid, 100)
  returning * into rec;
  return to_jsonb(rec) - 'created_by' - 'reviewed_by';
end $$;

revoke all on function public.headline_queue(), public.headline_review(uuid, text, text, text),
  public.headline_create(jsonb) from public, anon;
grant execute on function public.headline_queue(), public.headline_review(uuid, text, text, text),
  public.headline_create(jsonb) to authenticated;

-- Draft every 30 minutes, after sports-sync and the NBA results job have stored the latest finals.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('home-headline-drafts', '17,47 * * * *', $job$select private.draft_home_headlines()$job$);
  end if;
end $$;

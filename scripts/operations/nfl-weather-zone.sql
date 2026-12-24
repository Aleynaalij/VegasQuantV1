-- Owner-operated, one report per transaction. Defaults to preview. No DDL, grants,
-- cron, provider calls, or alternate notification dispatch. To publish after approval:
-- BEGIN; SET LOCAL vq.nfl_weather_publish = 'on'; <run this block>; COMMIT;
-- Execute only through the existing postgres server-origin session.
do $weather$
declare
  at_time timestamptz := now();
  eastern_day date := (at_time at time zone 'America/New_York')::date;
  author uuid;
  g record;
  o record;
  f jsonb;
  issued timestamptz;
  p_start timestamptz;
  p_end timestamptz;
  grid text;
  post uuid;
  existing record;
  post_title text;
  post_body text;
  precip text;
  write_enabled boolean := coalesce(current_setting('vq.nfl_weather_publish',true),'')='on';
  old_sub text := coalesce(current_setting('request.jwt.claim.sub',true),'');
  old_claims text := coalesce(current_setting('request.jwt.claims',true),'');
  old_automated text := coalesce(current_setting('vq.automated_post',true),'');
begin
  if current_user <> 'postgres' or session_user <> 'postgres' then
    raise exception 'Server-origin postgres session required';
  end if;
  select a.user_id into author
  from private.zone_automation a
  join public.community_profiles cp on cp.user_id=a.user_id
  where a.name='nba_threes' and cp.username='TheDealer'
    and private.is_dealer_publisher(a.user_id)
    and private.age_eligible(a.user_id) and cp.visible and cp.avatar is not null
    and a.user_id=(select user_id from private.zone_automation where name='vq_dealer');
  if author is null then raise exception 'Verified and eligible Dealer unavailable'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nfl-weather-zone',0));
  perform pg_advisory_xact_lock(hashtextextended(author::text,420));
  if write_enabled and exists(select 1 from public.community_posts
    where user_id=author and created_at>at_time-interval '35 seconds') then
    raise notice 'WAITING: normal Dealer throttle'; return;
  end if;

  for g in select id,slug,away_team,home_team,kickoff,roof,venue
    from public.games where upper(sport)='NFL' and kickoff_tbd=false
      and kickoff>at_time+interval '20 minutes' and kickoff<=at_time+interval '2 hours'
      and (kickoff at time zone 'America/New_York')::date=eastern_day
      and lower(roof)='outdoor'
    order by kickoff,id for share loop
    -- Only the already verified stadium grids from the collector. Do not substitute
    -- a city forecast or infer roof exposure. Unknown coverage simply does not post.
    grid:=case g.venue
      when 'Bank of America Stadium' then 'GSP/118,65'
      when 'Empower Field at Mile High' then 'BOU/62,62'
      when 'Lincoln Financial Field' then 'PHI/50,76'
      when 'Lumen Field' then 'SEW/125,67'
      when 'M&T Bank Stadium' then 'LWX/109,90'
      when 'MetLife Stadium' then 'OKX/30,46'
      when 'Nissan Stadium' then 'OHX/50,57'
      when 'Soldier Field' then 'LOT/76,72'
    end;
    if grid is null then continue; end if;
    post:=md5('nfl-kickoff-weather:'||eastern_day::text||':'||g.id::text)::uuid;
    select id,user_id,sport,kind,card,legs,stake into existing
      from public.community_posts where id=post;
    if found then
      if existing.user_id=author and existing.sport='nfl' and existing.kind='talk'
        and existing.card='vq-publication:v1' and existing.legs='[]'::jsonb and existing.stake is null
        then continue;
      else raise exception 'Weather publication identity requires reconciliation: %',post; end if;
    end if;
    select id,source,payload,recorded_at,observed_at into o
    from public.source_observations
    where game_id=g.id and kind='weather' and provider='NWS NFL kickoff forecast'
      and source='https://api.weather.gov/gridpoints/'||grid||'/forecast/hourly'
      and recorded_at<=at_time
    order by recorded_at desc,id desc limit 1;
    if not found then continue; end if;
    if o.recorded_at<at_time-interval '6 hours'
      or o.payload->>'type' is distinct from 'NFL_KICKOFF_FORECAST_V1'
      or o.payload->>'game_id' is distinct from g.id::text
      or o.payload->>'venue' is distinct from g.venue then continue; end if;
    f:=o.payload->'forecast';
    if jsonb_typeof(f) is distinct from 'object' then continue; end if;
    begin
      issued:=(o.payload->>'forecast_issued_at')::timestamptz;
      p_start:=(f->>'startTime')::timestamptz;
      p_end:=(f->>'endTime')::timestamptz;
      if (o.payload->>'kickoff')::timestamptz is distinct from g.kickoff
        or issued is null or issued<at_time-interval '6 hours' or issued>o.recorded_at
        or o.observed_at is distinct from issued
        or p_start is null or p_end is null or p_start>g.kickoff or p_end<=g.kickoff
        or jsonb_typeof(f->'temperature') is distinct from 'number'
        or not coalesce((f->>'temperature')::numeric between -100 and 150,false)
        or not coalesce(f->>'temperatureUnit' in ('F','C'),false)
        or not coalesce(f->>'windSpeed' ~ '^[0-9]{1,3}( to [0-9]{1,3})? mph$',false)
        or not coalesce(f->>'shortForecast' ~ '^[A-Za-z][A-Za-z ,.-]{0,79}$',false)
        then continue; end if;
    exception when invalid_datetime_format or datetime_field_overflow or invalid_text_representation or numeric_value_out_of_range then
      continue;
    end;
    if not coalesce(g.slug ~ '^[a-z0-9][a-z0-9-]{0,179}$',false) then continue; end if;
    precip:=null;
    if jsonb_typeof(f->'probabilityOfPrecipitation'->'value')='number' then
      if (f->'probabilityOfPrecipitation'->>'value')::numeric between 0 and 100 then
        precip:=f->'probabilityOfPrecipitation'->>'value';
      end if;
    end if;
    post_title:='NFL Weather · '||g.away_team||' @ '||g.home_team;
    post_body:='KICKOFF WEATHER · RESEARCH ONLY'||E'\n'
      ||g.venue||' · '||to_char(g.kickoff at time zone 'America/New_York','Mon DD, HH12:MI AM')||' ET'||E'\n\n'
      ||'Temperature: '||(f->>'temperature')||'°'||(f->>'temperatureUnit')||E'\n'
      ||'Wind: '||(f->>'windSpeed')||E'\n'
      ||'Conditions: '||(f->>'shortForecast')||E'\n'
      ||'Precipitation probability: '||coalesce(precip||'%','Not supplied')||E'\n\n'
      ||'NWS forecast issued '||to_char(issued at time zone 'America/New_York','Mon DD, HH12:MI AM')||' ET.'
      ||' This is a stadium-grid forecast, not observed field conditions. Gusts and actual conditions may differ. No picks, projection adjustments or EV claims.'||E'\n\n'
      ||'https://vegasquant.app/matchups/'||g.slug||E'\n'||o.source;
    if length(post_title)>120 or length(post_body)>2000 then raise exception 'Weather report exceeds publication bounds'; end if;
    if not write_enabled then
      raise notice 'PREVIEW % | observation % | % | %',post,o.id,post_title,post_body;
      return;
    end if;
    perform set_config('request.jwt.claim.sub',author::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('sub',author,'role','authenticated')::text,true);
    perform set_config('vq.automated_post','on',true);
    insert into public.community_posts(id,user_id,sport,kind,title,body,legs,stake)
      values(post,author,'nfl','talk',post_title,post_body,'[]'::jsonb,null);
    if not exists(select 1 from public.community_posts where id=post and user_id=author
      and kind='talk' and sport='nfl' and card='vq-publication:v1' and body=post_body
      and legs='[]'::jsonb and stake is null) then
      raise exception 'Native card or publication attribution verification failed';
    end if;
    perform set_config('request.jwt.claim.sub',old_sub,true);
    perform set_config('request.jwt.claims',old_claims,true);
    perform set_config('vq.automated_post',old_automated,true);
    raise notice 'POSTED % | observation %',post,o.id;
    return;
  end loop;
  raise notice 'NOTHING_READY: no fresh, verified, unpublished outdoor kickoff forecast in the window';
end
$weather$;

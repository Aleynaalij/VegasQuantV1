-- Add NHL full-game FanDuel shots on goal without changing existing gates, quotas, or data.
-- Exact-layout upgrade: if any writer has drifted, stop rather than overwrite it.
do $baseline$
begin
 if (select encode(sha256(convert_to(btrim(prosrc),'UTF8')),'hex') from pg_proc where oid=to_regprocedure('private.ingest_sports(jsonb)')) is distinct from '34b6caf3898b52e4088639bc978cc9d02c9869e75ea432241a07261d8756373e'
 or (select encode(sha256(convert_to(btrim(prosrc),'UTF8')),'hex') from pg_proc where oid=to_regprocedure('public.sports_reserve_credits(text,integer)')) is distinct from '70304bd08a1a2046b701dc2171d7ef8be421d291a1b988dc98fedc5e6070c31e'
 or (select encode(sha256(convert_to(btrim(prosrc),'UTF8')),'hex') from pg_proc where oid=to_regprocedure('private.create_member_prop_lay(text,jsonb)')) is distinct from 'b0ff21b2d02c446324c344dce5564ee23211b2cd0debbb461d753f57ec7ad214'
 or (select encode(sha256(convert_to(btrim(prosrc),'UTF8')),'hex') from pg_proc where oid=to_regprocedure('public.sports_grade_market(uuid)')) is distinct from '055c7e860459e38cf082cf8e947930ca42f1f16ef70f6be82eb08263a50f48d8'
 then raise exception 'NHL SOG requires the reviewed baseline writers'; end if;
end $baseline$;

create or replace function private.ingest_sports(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare s uuid; r jsonb; g public.sports_games; fp text; n integer:=0; v_sport text:=p->>'sport';m text;
begin
 if v_sport not in ('nhl','ncaab') or v_sport is null or octet_length(p::text)>15000000 then raise exception 'Invalid sport batch';end if;
 s:=private.sports_source(p->'source');
 for r in select value from jsonb_array_elements(coalesce(p->'games','[]')) loop
  if r->>'sport' is distinct from v_sport or coalesce(r->>'provider_id','')!~'^\d+$' or r->>'start_time' is null
  or r->>'slug' is null or r->'away'->>'provider_id' is null or r->'home'->>'provider_id' is null
  or r->'away'->>'id'=r->'home'->>'id' then raise exception 'Invalid fixture';end if;
  insert into public.sports_games(sport,provider_id,slug,start_time,payload)
  values(v_sport,r->>'provider_id',r->>'slug',(r->>'start_time')::timestamptz,r-'id')
  on conflict(sport,provider_id) do update set start_time=excluded.start_time,payload=excluded.payload,updated_at=now();
 end loop;
 for r in select value from jsonb_array_elements(coalesce(p->'markets','[]')) loop
  select * into g from public.sports_games where id=(r->>'game_id')::uuid and sports_games.sport=v_sport;
  if not found then raise exception 'Unknown market game';end if;m:=r->>'market';
  if m is null or r->>'observed_at' is null or r->>'expires_at' is null or r->>'settlement' is null or r->'source' is distinct from ((p->'source')-'body') or r->>'sport' is distinct from v_sport or r->>'book' is distinct from 'FanDuel' or r->>'period' is distinct from 'full_game'
   or (v_sport='ncaab' and m not in ('h2h','spreads')) or (v_sport='nhl' and m not in ('h2h','totals','player_points','player_goals','player_shots_on_goal','player_goal_scorer_anytime'))
   or g.start_time<=now() or coalesce((g.payload->>'start_time_tbd')::boolean,true)
   or coalesce((r->>'odds')::numeric,0)<>trunc(coalesce((r->>'odds')::numeric,0)) or abs(coalesce((r->>'odds')::numeric,0))<100 or abs((r->>'odds')::numeric)>100000
   or (r->>'observed_at')::timestamptz>now() or (r->>'observed_at')::timestamptz<now()-interval '30 minutes'
   or (r->>'expires_at')::timestamptz>least(g.start_time,(r->>'observed_at')::timestamptz+interval '30 minutes')
   or (m in ('totals','player_points','player_goals','player_shots_on_goal') and (coalesce(r->>'direction','') not in ('Over','Under') or r->>'line' is null))
   or (m in ('h2h','spreads') and (coalesce(r->>'side','') not in ('home','away') or r->>'selection' is distinct from (g.payload->(r->>'side')->>'name')))
   or (m='spreads' and r->>'line' is null)
   or (m='player_shots_on_goal' and (jsonb_typeof(r->'line') is distinct from 'number' or (r->>'line')::numeric not between 0 and 1000 or length(btrim(coalesce(r->>'player',''))) not between 2 and 60 or g.payload->'completed' is distinct from 'false'::jsonb or coalesce(g.payload->>'status','') ~* 'FINAL|CANCEL|POSTPON|SUSPEND|IN_PROGRESS|LIVE'))
   or (m='player_goal_scorer_anytime' and r->>'direction' is distinct from 'Yes')
   or (m like 'player_%' and (r->>'player' is null or r->>'settlement' is distinct from 'skater_stats_excluding_shootout'))
   or (m not like 'player_%' and r->>'settlement' is distinct from case when v_sport='nhl' then 'including_overtime_shootout' else 'including_overtime' end)
  then raise exception 'Invalid or stale sport market';end if;
  fp:=encode(sha256(convert_to((r-'id'-'source')::text,'UTF8')),'hex');
  insert into public.sports_markets(game_id,source_id,fingerprint,observed_at,expires_at,payload)
  values(g.id,s,fp,(r->>'observed_at')::timestamptz,(r->>'expires_at')::timestamptz,r-'id') on conflict(fingerprint) do nothing;
  if found then n:=n+1;end if;
 end loop;
 for r in select value from jsonb_array_elements(coalesce(p->'facts','[]')) loop
  select * into g from public.sports_games where id=(r->>'game_id')::uuid and sports_games.sport=v_sport;
  if not found then raise exception 'Unknown fact game';end if;
  fp:=encode(sha256(convert_to(jsonb_build_array(g.id,r->>'kind',r->'payload',p->'source'->>'sha256')::text,'UTF8')),'hex');
  insert into public.sports_facts(game_id,source_id,kind,fingerprint,payload,source) values(g.id,s,r->>'kind',fp,r->'payload',(p->'source')-'body') on conflict(fingerprint) do nothing;
 end loop;
 insert into public.feed_runs(provider,status,details) values('sports-sync:'||v_sport,coalesce(p->>'status','ok'),coalesce(p->'details','{}')||jsonb_build_object('markets_inserted',n));
 return jsonb_build_object('markets_inserted',n);
end $$;

create or replace function public.sports_reserve_credits(p_sport text,p_cost integer) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_cost not between 1 and (case when p_sport='nhl' then 4 else 3 end) then return false;end if;
 update private.sports_feed_settings set credit_day=(now() at time zone 'America/New_York')::date,
 daily_reserved=(case when credit_day=(now() at time zone 'America/New_York')::date then daily_reserved else 0 end)+p_cost
 where sport=p_sport and (credits_remaining is null or credits_remaining>1000)
 and (case when credit_day=(now() at time zone 'America/New_York')::date then daily_reserved else 0 end)+p_cost<=case when p_sport='nhl' then 150 else 50 end;
 return found;
end $$;

create or replace function private.create_member_prop_lay(p_title text,p_legs jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 leg jsonb; g record; snap record; o jsonb; market text; player text; side text; line numeric; athlete text;
 sport text; gid uuid; teams text; kickoff timestamptz; price int; quoted timestamptz;
 snapshot jsonb:='[]'; keys text[]:='{}'; families text[]:='{}'; family text; key text; first timestamptz; result uuid;
begin
 if auth.uid() is null or not private.has_membership() then raise exception 'Sign in with an active membership'; end if;
 if private.age_member_allowed() is not true then raise exception 'Age verification required'; end if;
 if not private.member_prop_lay_session_live() then raise exception 'Your session has ended. Sign in again'; end if;
 if p_title is null or length(trim(p_title)) not between 1 and 80 then raise exception 'Use a name under 80 characters'; end if;
 if p_legs is null or jsonb_typeof(p_legs)<>'array' or jsonb_array_length(p_legs) not between 2 and 12 then raise exception 'Choose two to twelve legs'; end if;
 if (select count(*) from public.member_prop_lays where user_id=auth.uid())>=200 then raise exception 'You have 200 saved lays. Delete one to save another'; end if;
 for leg in select value from jsonb_array_elements(p_legs) loop
  sport:=coalesce(leg->>'sport','nba');
  market:=leg->>'market'; player:=trim(leg->>'player'); side:=leg->>'side'; athlete:=leg->>'athlete_id';
  if sport not in ('nba','nhl','nfl') or market is null or side is null
   or side not in ('over','under') or player is null or length(player) not between 2 and 60
   or jsonb_typeof(leg->'line') is distinct from 'number' or leg->>'game_id' is null
   or (leg->>'game_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   or (sport='nba' and market not in ('player_points','player_rebounds'))
   or (sport='nhl' and market not in ('player_points','player_goals','player_shots_on_goal'))
   or (sport='nfl' and market not in ('player_pass_yds','player_rush_yds','player_reception_yds'))
   then raise exception 'A selected leg is not valid'; end if;
  if athlete is not null and athlete !~ '^[0-9]{1,12}$' then athlete:=null; end if;
  line:=(leg->>'line')::numeric;
  if line<0 or line>1000 then raise exception 'A selected leg is not valid'; end if;
  gid:=(leg->>'game_id')::uuid;
  o:=null;
  if sport='nba' then
   select * into g from public.nba_games where id=(leg->>'game_id')::uuid;
   if not found or g.tipoff_tbd or g.tipoff<=now() then raise exception 'Choose legs from games that have not started'; end if;
   -- FanDuel's newest snapshot for this game and market, recent enough to still be the line.
   select coalesce(observed_at,recorded_at) quoted_at,payload into snap from public.nba_observations
    where game_id=g.id and kind='prop' and payload->>'book'='FanDuel' and payload->>'market'=market
    order by recorded_at desc limit 1;
   if not found or snap.quoted_at>now()+interval '5 minutes'
    or snap.quoted_at<now()-(case when g.tipoff-now()>interval '8 hours' then interval '7 hours'
     when g.tipoff-now()>interval '2 hours' then interval '3 hours' else interval '1 hour' end) then raise exception 'A line is no longer current. Refresh and try again'; end if;
   select value into o from jsonb_array_elements(snap.payload->'outcomes')
    where trim(value->>'description')=player and lower(value->>'name')=side and (value->>'point')::numeric=line limit 1;
   kickoff:=g.tipoff;
   teams:=coalesce(g.away_abbreviation,g.away_team)||' @ '||coalesce(g.home_abbreviation,g.home_team);
   quoted:=snap.quoted_at;
  elsif sport='nfl' then
   select f.kickoff,f.away_team,f.home_team into g from public.games f
    where f.id=gid and f.sport='nfl' and f.kickoff_tbd is false and f.kickoff>now() and f.kickoff<=now()+interval '7 days';
   if not found then raise exception 'Choose legs from games that have not started'; end if;
   select q.observed_at,q.recorded_at,q.source,q.payload into snap from public.source_observations q
    where q.game_id=gid and q.kind='odds' and q.provider='The Odds API props'
     and coalesce(q.payload->>'quote_phase','pregame')='pregame'
     and coalesce(q.payload->>'period','full_game')='full_game' and q.payload->>'book'='FanDuel' and q.payload->>'market'=market
    order by q.recorded_at desc,q.id desc limit 1;
   if not found or snap.observed_at is null or snap.observed_at>now()
    or snap.observed_at<=now()-interval '1 hour' or snap.recorded_at>now()
    or coalesce(snap.source,'') not like 'https://%'
    then raise exception 'A line is no longer current. Refresh and try again'; end if;
   select value into o from jsonb_array_elements(case when jsonb_typeof(snap.payload->'outcomes')='array' then snap.payload->'outcomes' else '[]'::jsonb end)
    where trim(value->>'description')=player and lower(value->>'name')=side and value->'point'=to_jsonb(line) limit 1;
   kickoff:=g.kickoff; teams:=g.away_team||' @ '||g.home_team; quoted:=snap.observed_at; athlete:=null;
  else
   select h.start_time,h.payload into g from public.sports_games h
    where h.id=gid and h.sport='nhl' and h.start_time>now() and h.start_time<=now()+interval '7 days'
     and h.payload->'completed'='false'::jsonb and h.payload->'start_time_tbd'='false'::jsonb
     and coalesce(h.payload->>'status','') !~* 'FINAL|CANCEL|POSTPON|SUSPEND|IN_PROGRESS|LIVE';
   if not found then raise exception 'Choose legs from games that have not started'; end if;
   select max(m.observed_at) as newest into snap from public.sports_markets m
    where m.game_id=gid and m.payload->>'market'=market and m.payload->>'book'='FanDuel';
   if snap.newest is null or snap.newest>now() or snap.newest<=now()-interval '30 minutes'
    then raise exception 'A line is no longer current. Refresh and try again'; end if;
   if market='player_shots_on_goal' and not exists (
    select 1 from public.sports_markets m
    where m.game_id=gid and m.payload->>'market'=market and m.payload->>'sport'='nhl'
     and m.payload->>'book'='FanDuel' and m.observed_at=snap.newest and m.expires_at>now()
     and m.payload->>'period'='full_game' and m.payload->>'settlement'='skater_stats_excluding_shootout'
     and m.payload#>>'{source,url}' like 'https://%' and trim(m.payload->>'player')=player
     and m.payload->'line'=to_jsonb(line)
     and jsonb_typeof(m.payload->'odds')='number' and (m.payload->>'odds') ~ '^-?[0-9]{3,6}$'
     and abs((m.payload->>'odds')::int) between 100 and 100000
    having count(*) filter (where lower(m.payload->>'direction')='over')=1
       and count(*) filter (where lower(m.payload->>'direction')='under')=1
   ) then raise exception 'Both current shots-on-goal prices are required. Refresh and try again';end if;
   select jsonb_build_object('price', m.payload->'odds','athlete_id',m.payload->>'athlete_id') into o
    from public.sports_markets m where m.game_id=gid and m.payload->>'market'=market
     and m.payload->>'sport'='nhl' and m.payload->>'book'='FanDuel' and m.observed_at=snap.newest and m.expires_at>now()
     and m.payload->>'period'='full_game' and m.payload->>'settlement'='skater_stats_excluding_shootout'
     and m.payload#>>'{source,url}' like 'https://%' and trim(m.payload->>'player')=player and m.payload->'line'=to_jsonb(line)
     and lower(m.payload->>'direction')=side order by m.id limit 1;
   kickoff:=g.start_time; teams:=(g.payload#>>'{away,name}')||' @ '||(g.payload#>>'{home,name}'); quoted:=snap.newest;
   athlete:=case when (o->>'athlete_id') ~ '^[0-9]{1,12}$' then o->>'athlete_id' end;
  end if;
  if o is null then raise exception '% % % has moved. Refresh and try again',player,side,line; end if;
  price:=case when jsonb_typeof(o->'price')='number' and (o->>'price') ~ '^-?[0-9]{1,8}$' then (o->>'price')::int end;
  if sport<>'nba' and (price is null or abs(price)<100 or teams is null) then raise exception 'A selected leg has no verified price'; end if;
  family:=sport||':'||gid::text||':'||lower(player)||':'||market;
  if family=any(families) then raise exception 'Choose one line per player and stat'; end if;
  families:=array_append(families,family);
  key:=(case when sport='nba' then '' else sport||'|' end)||gid::text||'|'||market||'|'||lower(player)||'|'||line::text||'|'||side;
  keys:=array_append(keys,key);
  snapshot:=snapshot||jsonb_build_array(jsonb_build_object(
   'game_id',gid,'game',teams,'sport',sport,
   'tipoff',kickoff,'player',player,'athlete_id',athlete,'market',market,'line',line,'side',side,
   'price',price,'book','FanDuel','quoted_at',quoted));
  first:=least(first,kickoff);
 end loop;
 select array_agg(k order by k) into keys from unnest(keys) k;
 insert into public.member_prop_lays(user_id,title,leg_keys,legs,first_tipoff)
 values(auth.uid(),trim(p_title),keys,snapshot,first)
 on conflict(user_id,leg_keys) do update set title=excluded.title,legs=excluded.legs,first_tipoff=excluded.first_tipoff returning id into result;
 return result;
end $$;


-- No SOG result backing is shipped; never fall through and grade shots as goals.
create or replace function public.sports_grade_market(p_market uuid) returns text language plpgsql stable security invoker set search_path='' as $$
declare m jsonb;r jsonb;v numeric;line numeric;players jsonb;n integer;player jsonb;begin
 select payload into m from public.sports_markets where id=p_market;if not found then return 'PENDING';end if;
 if m->>'market'='player_shots_on_goal' then return 'PENDING';end if;
 select s.payload into r from public.sports_results s join public.sports_result_progress p using(game_id) where s.game_id=(m->>'game_id')::uuid and p.status='FINAL';if not found then return 'PENDING';end if;
 if m->>'market' in ('h2h','spreads') then
  if m->>'side' not in ('away','home') then return 'PENDING';end if;
  v:=case when m->>'side'='home' then (r->>'home_score')::numeric-(r->>'away_score')::numeric else (r->>'away_score')::numeric-(r->>'home_score')::numeric end;
  if m->>'market'='spreads' then v:=v+(m->>'line')::numeric;end if;
 elsif m->>'market'='totals' then v:=(r->>'away_score')::numeric+(r->>'home_score')::numeric;
 else
  select count(*),jsonb_agg(x) into n,players from jsonb_array_elements(r->'players')x where case when m->>'athlete_id' is not null then x->>'athlete_id'=m->>'athlete_id' else lower(x->>'player')=lower(m->>'player') end;
  if n<>1 then return 'PENDING';end if;player:=players->0;
  if coalesce((player->>'participation_uncertain')::boolean,false) then return 'PENDING';end if;
  if not (player->>'played')::boolean then return 'VOID';end if;
  v:=(player->>case when m->>'market'='player_points' then 'points' else 'goals' end)::numeric;
  if v is null then return 'PENDING';end if;
  if m->>'market'='player_goal_scorer_anytime' then return case when v>0 then 'WIN' else 'LOSS' end;end if;
 end if;
 if m->>'market' not in ('h2h','spreads') then
  if m->>'line' is null or m->>'direction' not in ('Over','Under') then return 'PENDING';end if;
  v:=(v-(m->>'line')::numeric)*case when m->>'direction'='Over' then 1 else -1 end;
 end if;
 -- Incomplete persisted finals are unknown, never a loss by NULL fallthrough.
 if v is null then return 'PENDING';end if;
 return case when v>0 then 'WIN' when v=0 then 'PUSH' else 'LOSS' end;
end $$;

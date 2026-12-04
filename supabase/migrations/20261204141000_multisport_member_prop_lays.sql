-- Candidate only: extend account saves to exact, current NFL and NHL FanDuel player lines.
-- Existing authentication, owner RLS, NBA quote windows and NBA saved-leg keys stay intact.
-- Provider pulls, credit accounting, and projection permissions are not changed.
-- Require the authenticated caller's current persisted session, not just a still-signed JWT.
-- Do not re-check subscription for reading personal history: active members and former
-- members who remain age-eligible retain access to their own saved records.
create function private.member_prop_lay_session_live() returns boolean
language sql stable security definer set search_path='' as $session$
  select exists (
    select 1 from auth.sessions s
    join auth.users u on u.id=s.user_id
    where s.user_id=(select auth.uid())
      and s.id::text=(select auth.jwt())->>'session_id'
      and (s.not_after is null or s.not_after>now())
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now())
      and not coalesce(u.is_anonymous,false)
  );
$session$;
revoke all on function private.member_prop_lay_session_live() from public,anon,authenticated;
grant execute on function private.member_prop_lay_session_live() to authenticated;

-- Restrictive policies preserve the existing permissive owner check and cannot
-- be bypassed by another permissive policy. Use one session check per statement.
create policy member_prop_lay_live_read on public.member_prop_lays
as restrictive for select to authenticated
using ((select private.member_prop_lay_session_live()) and (select private.age_member_allowed()));
create policy member_prop_lay_live_delete on public.member_prop_lays
as restrictive for delete to authenticated
using ((select private.member_prop_lay_session_live()) and (select private.age_member_allowed()));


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
   or (sport='nhl' and market not in ('player_points','player_goals'))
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
revoke all on function private.create_member_prop_lay(text,jsonb) from public,anon,authenticated;
grant execute on function private.create_member_prop_lay(text,jsonb) to authenticated;

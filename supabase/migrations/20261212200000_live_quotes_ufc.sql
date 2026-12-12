-- Live lines on the UFC desk (Mike, Dec 12: "add live lines to the UFC page too"). live_quotes
-- takes 'ufc' rows: game_id is the ESPN bout id, the fighter ESPN lists first is stored as "away",
-- the other as "home"; h2h is the fight moneyline and totals is total rounds. Same members + age
-- gate as every other sport; ingest is unchanged apart from accepting the sport.
begin;

alter table public.live_quotes drop constraint live_quotes_sport_check;
alter table public.live_quotes add constraint live_quotes_sport_check
 check(sport in ('nfl','nba','nhl','ncaab','soccer','ufc'));

create or replace function private.ingest_live_quotes(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb; o jsonb; n integer:=0; v_sport text:=p->>'sport'; v_susp boolean;
begin
 if v_sport is null or v_sport not in ('nfl','nba','nhl','ncaab','soccer','ufc') or octet_length(p::text)>1000000
  or jsonb_typeof(p->'snapshots') is distinct from 'array' or jsonb_array_length(p->'snapshots')>3000
 then raise exception 'Invalid live batch';end if;
 for r in select value from jsonb_array_elements(p->'snapshots') loop
  v_susp:=(r->'suspended')='true'::jsonb;
  if coalesce(r->>'game_id','') !~ '^[0-9]{1,15}$'
   or r->>'book' is null or r->>'book' not in ('DraftKings','FanDuel','BetMGM','Caesars','BetRivers','Fanatics','ESPN BET','bet365','Hard Rock Bet')
   or r->>'market' is null or r->>'market' not in ('h2h','spreads','totals')
   or jsonb_typeof(r->'suspended') is distinct from 'boolean'
   or r->>'observed_at' is null
   or (r->>'observed_at')::timestamptz>now()+interval '1 minute' or (r->>'observed_at')::timestamptz<now()-interval '3 minutes'
   or jsonb_typeof(r->'outcomes') is distinct from 'array'
   or (v_susp and jsonb_array_length(r->'outcomes')<>0)
   or (not v_susp and jsonb_array_length(r->'outcomes') not between 2 and 3)
  then raise exception 'Invalid or stale live quote';end if;
  for o in select value from jsonb_array_elements(r->'outcomes') loop
   if jsonb_typeof(o->'price') is distinct from 'number' or (o->>'price')::numeric<>trunc((o->>'price')::numeric)
    or abs((o->>'price')::numeric)<100 or abs((o->>'price')::numeric)>100000
    or coalesce(o->>'side','') not in ('home','away','draw','over','under')
    or jsonb_typeof(o->'point') not in ('number','null')
    or (r->>'market'<>'h2h' and jsonb_typeof(o->'point')<>'number')
    or (r->>'market'='h2h' and jsonb_typeof(o->'point')<>'null')
    or (r->>'market'='totals' and o->>'side' not in ('over','under'))
    or (r->>'market'<>'totals' and o->>'side' in ('over','under'))
    or (r->>'market'='spreads' and o->>'side'='draw')
   then raise exception 'Invalid live price';end if;
  end loop;
  insert into public.live_quotes as q(sport,game_id,book,market,outcomes,prev_outcomes,suspended,observed_at,changed_at)
  values(v_sport,r->>'game_id',r->>'book',r->>'market',r->'outcomes',null,v_susp,(r->>'observed_at')::timestamptz,(r->>'observed_at')::timestamptz)
  on conflict(sport,game_id,book,market) do update set
   prev_outcomes=case when q.outcomes is distinct from excluded.outcomes and jsonb_array_length(q.outcomes)>0 then q.outcomes else q.prev_outcomes end,
   changed_at=case when q.outcomes is distinct from excluded.outcomes then excluded.observed_at else q.changed_at end,
   outcomes=excluded.outcomes,
   suspended=excluded.suspended,
   observed_at=excluded.observed_at
  where excluded.observed_at>=q.observed_at;
  if found then n:=n+1;end if;
 end loop;
 -- Live games end within hours; nothing older is ever shown.
 delete from public.live_quotes where observed_at<now()-interval '6 hours';
 return jsonb_build_object('live_quotes_saved',n);
end $$;

commit;

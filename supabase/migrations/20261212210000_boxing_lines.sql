-- Boxing lines (Mike, Dec 12: "add live lines to boxing too"). ESPN has no boxing feed, so the
-- bouts come from PropLine's boxing events via boxing-sync: boxing_bouts is the public schedule
-- (two fighter names, a start time, whether the bout is in the ring), keyed by PropLine's event id.
-- Prices stay members only: pregame in fight_quotes (already accepts 'boxing'), in-fight in
-- live_quotes, which now takes 'boxing' (the away fighter is PropLine's away name). Ingest is
-- unchanged apart from accepting the sport.
begin;

create table public.boxing_bouts(
 id text primary key check(id ~ '^[0-9]{1,12}$'),
 away text not null check(length(trim(away)) between 1 and 120),
 home text not null check(length(trim(home)) between 1 and 120),
 starts_at timestamptz not null,
 live boolean not null default false,
 seen_at timestamptz not null,
 created_at timestamptz not null default now()
);
create index boxing_bouts_start on public.boxing_bouts(starts_at);
alter table public.boxing_bouts enable row level security;
revoke all on public.boxing_bouts from public,anon,authenticated;
grant select on public.boxing_bouts to anon,authenticated;
grant all on public.boxing_bouts to service_role;
-- Who fights whom and when is public, like the UFC card from ESPN; prices are not in this table.
create policy public_read on public.boxing_bouts for select to anon,authenticated using(true);

alter table public.live_quotes drop constraint live_quotes_sport_check;
alter table public.live_quotes add constraint live_quotes_sport_check
 check(sport in ('nfl','nba','nhl','ncaab','soccer','ufc','boxing'));

create or replace function private.ingest_live_quotes(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb; o jsonb; n integer:=0; v_sport text:=p->>'sport'; v_susp boolean;
begin
 if v_sport is null or v_sport not in ('nfl','nba','nhl','ncaab','soccer','ufc','boxing') or octet_length(p::text)>1000000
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

-- Boxing pregame prices keep coming after PropLine's listed start (often the card start, not the
-- bout's), until the bout goes live: boxing quotes may carry a listed start up to 12 hours past.
-- UFC is unchanged (its start is ESPN's own). Otherwise identical to the original ingest.
create or replace function private.ingest_fight_quotes(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb; o jsonb; n integer:=0; v_sport text:=p->>'sport';
 -- Earliest listed start accepted: now for UFC, 12 hours back for boxing.
 v_floor timestamptz:=now()-(case when p->>'sport'='boxing' then interval '12 hours' else interval '0' end);
begin
 if v_sport is null or v_sport not in ('ufc','boxing') or octet_length(p::text)>5000000
  or jsonb_typeof(p->'snapshots') is distinct from 'array' or jsonb_array_length(p->'snapshots')>2000
 then raise exception 'Invalid fight batch';end if;
 for r in select value from jsonb_array_elements(p->'snapshots') loop
  if coalesce(r->>'event_id','') !~ '^[0-9]{1,12}$' or coalesce(r->>'bout_id','') !~ '^[0-9]{1,12}$'
   or r->>'book' is null or r->>'book' not in ('DraftKings','FanDuel','BetMGM','Caesars','BetRivers','Fanatics','ESPN BET','bet365','Hard Rock Bet')
   or coalesce(r->>'market','') !~ '^[a-z0-9_]{1,64}$'
   or r->>'starts_at' is null or (r->>'starts_at')::timestamptz>now()+interval '30 days'
   or (r->>'starts_at')::timestamptz<=v_floor
   or r->>'observed_at' is null
   or (r->>'observed_at')::timestamptz>now()+interval '5 minutes' or (r->>'observed_at')::timestamptz<now()-interval '30 minutes'
   or jsonb_typeof(r->'outcomes') is distinct from 'array' or jsonb_array_length(r->'outcomes') not between 1 and 200
  then raise exception 'Invalid or stale fight quote';end if;
  for o in select value from jsonb_array_elements(r->'outcomes') loop
   if jsonb_typeof(o->'price') is distinct from 'number' or (o->>'price')::numeric<>trunc((o->>'price')::numeric)
    or abs((o->>'price')::numeric)<100 or abs((o->>'price')::numeric)>100000
    or coalesce(trim(o->>'name'),'')='' or length(o->>'name')>120
    or (o ? 'point' and jsonb_typeof(o->'point') not in ('number','null'))
    or (o ? 'description' and jsonb_typeof(o->'description') not in ('string','null'))
    or length(coalesce(o->>'description',''))>120
   then raise exception 'Invalid fight price';end if;
  end loop;
  insert into public.fight_quotes(sport,event_id,bout_id,starts_at,book,market,observed_at,payload,fingerprint)
  values(v_sport,r->>'event_id',r->>'bout_id',(r->>'starts_at')::timestamptz,r->>'book',r->>'market',(r->>'observed_at')::timestamptz,
   jsonb_build_object('outcomes',r->'outcomes'),
   encode(sha256(convert_to(jsonb_build_array(r->>'bout_id',r->>'book',r->>'market',r->>'observed_at',r->'outcomes')::text,'UTF8')),'hex'))
  on conflict(fingerprint) do nothing;
  if found then n:=n+1;end if;
 end loop;
 -- The board reads the last two hours; keep two days for audits.
 delete from public.fight_quotes where observed_at<now()-interval '2 days';
 return jsonb_build_object('fight_quotes_inserted',n);
end $$;
commit;

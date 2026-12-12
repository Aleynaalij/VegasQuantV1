-- In-game lines for the live board (Mike, Dec 12: "live lines should pop up and be easy to see like
-- a FanDuel page"). One row per ESPN game, book and market (spread, total, moneyline): the book's
-- latest in-play price, the one before it (so the board can show which way it moved) and whether
-- the market is suspended. Members read it, age-verified accounts only, the same as fight_quotes
-- and sports_book_quotes; only the server writes. Prices only: no selections, grading or picks.
begin;

create table public.live_quotes(
 sport text not null check(sport in ('nfl','nba','nhl','ncaab','soccer')),
 game_id text not null check(game_id ~ '^[0-9]{1,15}$'),
 book text not null check(book in ('DraftKings','FanDuel','BetMGM','Caesars','BetRivers','Fanatics','ESPN BET','bet365','Hard Rock Bet')),
 market text not null check(market in ('h2h','spreads','totals')),
 outcomes jsonb not null check(jsonb_typeof(outcomes)='array' and jsonb_array_length(outcomes)<=3),
 prev_outcomes jsonb check(prev_outcomes is null or jsonb_typeof(prev_outcomes)='array'),
 suspended boolean not null,
 observed_at timestamptz not null,
 changed_at timestamptz not null,
 primary key(sport,game_id,book,market)
);
create index live_quotes_observed on public.live_quotes(observed_at);
alter table public.live_quotes enable row level security;
revoke all on public.live_quotes from public,anon,authenticated;
grant select on public.live_quotes to anon,authenticated;
grant all on public.live_quotes to service_role;
create policy member_read on public.live_quotes for select to anon,authenticated using((select private.has_membership()));
create policy age_verified_account on public.live_quotes as restrictive for all to authenticated using((select private.age_member_allowed()));

-- Server-only ingest. Each snapshot is one book's main in-play market on one live game, updated in
-- the last three minutes: two or three sides with sane American prices, or a suspension with none.
-- Anything else rejects the whole batch. A changed price keeps the old one as prev_outcomes.
create function private.ingest_live_quotes(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb; o jsonb; n integer:=0; v_sport text:=p->>'sport'; v_susp boolean;
begin
 if v_sport is null or v_sport not in ('nfl','nba','nhl','ncaab','soccer') or octet_length(p::text)>1000000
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
create function public.ingest_live_quotes(p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.ingest_live_quotes(p)$$;
revoke all on function private.ingest_live_quotes(jsonb),public.ingest_live_quotes(jsonb) from public,anon,authenticated;
grant execute on function private.ingest_live_quotes(jsonb),public.ingest_live_quotes(jsonb) to service_role;

commit;

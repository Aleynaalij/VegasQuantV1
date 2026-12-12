-- UFC (and later boxing) lines from PropLine, every market the books post on a fight (Mike, Dec 12).
-- Fights are not sports_games: the card and fighters come from ESPN's public feed at read time, so
-- quotes are keyed by ESPN's event and bout ids. Members read them, age-verified accounts only, the
-- same as sports_book_quotes; only the server writes. No selections, grading or publication.
begin;

create table public.fight_quotes(
 id uuid primary key default gen_random_uuid(),
 sport text not null check(sport in ('ufc','boxing')),
 event_id text not null check(event_id ~ '^[0-9]{1,12}$'),
 bout_id text not null check(bout_id ~ '^[0-9]{1,12}$'),
 starts_at timestamptz not null,
 book text not null check(book in ('DraftKings','FanDuel','BetMGM','Caesars','BetRivers','Fanatics','ESPN BET','bet365','Hard Rock Bet')),
 market text not null check(market ~ '^[a-z0-9_]{1,64}$'),
 observed_at timestamptz not null,
 payload jsonb not null check(jsonb_typeof(payload->'outcomes')='array' and jsonb_array_length(payload->'outcomes') between 1 and 200),
 fingerprint text not null unique,
 created_at timestamptz not null default now()
);
create index fight_quotes_bout on public.fight_quotes(bout_id,observed_at desc);
create index fight_quotes_event on public.fight_quotes(event_id,observed_at desc);
alter table public.fight_quotes enable row level security;
revoke all on public.fight_quotes from public,anon,authenticated;
grant select on public.fight_quotes to anon,authenticated;
grant all on public.fight_quotes to service_role;
create policy member_read on public.fight_quotes for select to anon,authenticated using((select private.has_membership()));
create policy age_verified_account on public.fight_quotes as restrictive for all to authenticated using((select private.age_member_allowed()));

-- Server-only ingest. Each snapshot is one book's complete market on one upcoming bout, observed
-- in the last 30 minutes, with sane American prices; anything else rejects the whole batch.
create function private.ingest_fight_quotes(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb; o jsonb; n integer:=0; v_sport text:=p->>'sport';
begin
 if v_sport is null or v_sport not in ('ufc','boxing') or octet_length(p::text)>5000000
  or jsonb_typeof(p->'snapshots') is distinct from 'array' or jsonb_array_length(p->'snapshots')>2000
 then raise exception 'Invalid fight batch';end if;
 for r in select value from jsonb_array_elements(p->'snapshots') loop
  if coalesce(r->>'event_id','') !~ '^[0-9]{1,12}$' or coalesce(r->>'bout_id','') !~ '^[0-9]{1,12}$'
   or r->>'book' is null or r->>'book' not in ('DraftKings','FanDuel','BetMGM','Caesars','BetRivers','Fanatics','ESPN BET','bet365','Hard Rock Bet')
   or coalesce(r->>'market','') !~ '^[a-z0-9_]{1,64}$'
   or r->>'starts_at' is null or (r->>'starts_at')::timestamptz<=now() or (r->>'starts_at')::timestamptz>now()+interval '30 days'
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
create function public.ingest_fight_quotes(p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.ingest_fight_quotes(p)$$;
revoke all on function private.ingest_fight_quotes(jsonb),public.ingest_fight_quotes(jsonb) from public,anon,authenticated;
grant execute on function private.ingest_fight_quotes(jsonb),public.ingest_fight_quotes(jsonb) to service_role;

commit;

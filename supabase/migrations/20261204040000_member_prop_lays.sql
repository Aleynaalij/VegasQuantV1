-- Saved NBA prop lays: a member's own slip from Build a Lay, kept on the account.
-- Private snapshots, never analyst publications or wagers. Every leg is rebuilt on the
-- server from FanDuel's latest quote for that game and market; the client only names
-- the game, market, player, line and side, and its price is never trusted.
create table public.member_prop_lays (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 title text not null check(length(trim(title)) between 1 and 80),
 leg_keys text[] not null check(cardinality(leg_keys) between 2 and 12),
 legs jsonb not null check(jsonb_typeof(legs)='array' and jsonb_array_length(legs) between 2 and 12),
 first_tipoff timestamptz not null,
 created_at timestamptz not null default now(),
 unique(user_id,leg_keys)
);
alter table public.member_prop_lays enable row level security;
revoke all on public.member_prop_lays from public,anon,authenticated;
grant select,delete on public.member_prop_lays to authenticated;
create policy own_member_prop_lays_read on public.member_prop_lays for select to authenticated using(user_id=(select auth.uid()));
create policy own_member_prop_lays_delete on public.member_prop_lays for delete to authenticated using(user_id=(select auth.uid()));
create index member_prop_lays_owner on public.member_prop_lays(user_id,created_at desc);

-- Definer is needed only to read the member-gated quotes and insert into an RPC-only table.
-- Ownership is bound to auth.uid; each leg must match FanDuel's current quote, before tipoff.
create function private.create_member_prop_lay(p_title text,p_legs jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 leg jsonb; g record; snap record; o jsonb; market text; player text; side text; line numeric; athlete text;
 snapshot jsonb:='[]'; keys text[]:='{}'; families text[]:='{}'; family text; key text; first timestamptz; result uuid;
begin
 if auth.uid() is null or not private.has_membership() then raise exception 'Sign in with an active membership'; end if;
 if p_title is null or length(trim(p_title)) not between 1 and 80 then raise exception 'Use a name under 80 characters'; end if;
 if p_legs is null or jsonb_typeof(p_legs)<>'array' or jsonb_array_length(p_legs) not between 2 and 12 then raise exception 'Choose two to twelve legs'; end if;
 if (select count(*) from public.member_prop_lays where user_id=auth.uid())>=200 then raise exception 'You have 200 saved lays. Delete one to save another'; end if;
 for leg in select value from jsonb_array_elements(p_legs) loop
  market:=leg->>'market'; player:=trim(leg->>'player'); side:=leg->>'side'; athlete:=leg->>'athlete_id';
  if market not in ('player_points','player_rebounds') or side not in ('over','under') or player is null or length(player) not between 2 and 60
   or jsonb_typeof(leg->'line')<>'number' or (leg->>'game_id') !~ '^[0-9a-f-]{36}$' then raise exception 'A selected leg is not valid'; end if;
  if athlete is not null and athlete !~ '^[0-9]{1,12}$' then athlete:=null; end if;
  line:=(leg->>'line')::numeric;
  select * into g from public.nba_games where id=(leg->>'game_id')::uuid;
  if not found or g.tipoff_tbd or g.tipoff<=now() then raise exception 'Choose legs from games that have not started'; end if;
  -- FanDuel's newest snapshot for this game and market, recent enough to still be the line.
  select recorded_at,payload into snap from public.nba_observations
   where game_id=g.id and kind='prop' and payload->>'book'='FanDuel' and payload->>'market'=market
   order by recorded_at desc limit 1;
  if not found or snap.recorded_at<now()-interval '3 hours' then raise exception 'A line is no longer current. Refresh and try again'; end if;
  select value into o from jsonb_array_elements(snap.payload->'outcomes')
   where trim(value->>'description')=player and lower(value->>'name')=side and (value->>'point')::numeric=line limit 1;
  if o is null then raise exception '% % % has moved. Refresh and try again',player,side,line; end if;
  family:=g.id::text||':'||lower(player)||':'||market;
  if family=any(families) then raise exception 'Choose one line per player and stat'; end if;
  families:=array_append(families,family);
  key:=g.id::text||'|'||market||'|'||lower(player)||'|'||line::text||'|'||side;
  keys:=array_append(keys,key);
  snapshot:=snapshot||jsonb_build_array(jsonb_build_object(
   'game_id',g.id,'game',coalesce(g.away_abbreviation,g.away_team)||' @ '||coalesce(g.home_abbreviation,g.home_team),
   'tipoff',g.tipoff,'player',player,'athlete_id',athlete,'market',market,'line',line,'side',side,
   'price',case when jsonb_typeof(o->'price')='number' then (o->>'price')::int end,
   'book','FanDuel','quoted_at',snap.recorded_at));
  first:=least(first,g.tipoff);
 end loop;
 select array_agg(k order by k) into keys from unnest(keys) k;
 insert into public.member_prop_lays(user_id,title,leg_keys,legs,first_tipoff)
 values(auth.uid(),trim(p_title),keys,snapshot,first)
 on conflict(user_id,leg_keys) do update set title=excluded.title,legs=excluded.legs,first_tipoff=excluded.first_tipoff returning id into result;
 return result;
end $$;
revoke all on function private.create_member_prop_lay(text,jsonb) from public,anon,authenticated;
grant execute on function private.create_member_prop_lay(text,jsonb) to authenticated;
create function public.create_member_prop_lay(p_title text,p_legs jsonb) returns uuid
language sql security invoker set search_path='' as $$select private.create_member_prop_lay(p_title,p_legs)$$;
revoke all on function public.create_member_prop_lay(text,jsonb) from public,anon,authenticated;
grant execute on function public.create_member_prop_lay(text,jsonb) to authenticated;

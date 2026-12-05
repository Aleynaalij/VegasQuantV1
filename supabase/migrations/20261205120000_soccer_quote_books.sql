-- Soccer pilot: the sportsbook is a parameter (FanDuel default, DraftKings allowed).
-- FanDuel's alternate corners pair ambiguously and its cards market was unavailable on Dec 5,
-- so the pilot can read DraftKings. Each quote keeps the book it came from; nothing is relabelled.
begin;

drop function public.ingest_soccer_quotes(uuid,text,timestamptz,text,jsonb);
create function public.ingest_soccer_quotes(
  p_match uuid, p_market text, p_observed timestamptz, p_source text, p_quotes jsonb,
  p_book text default 'FanDuel'
) returns integer language plpgsql security definer set search_path='' as $$
declare affected integer;
begin
  if p_market is null or p_market not in ('match_goals','match_corners','match_cards','player_shots_on_target')
     or p_book is null or p_book not in ('FanDuel','DraftKings')
     or p_observed is null or p_observed > now() or p_observed < now() - interval '3 hours'
     or p_source is null or p_source not like 'https://api.the-odds-api.com/v4/sports/soccer_%'
     or jsonb_typeof(p_quotes) is distinct from 'array' or jsonb_array_length(p_quotes) > 500 then
    raise exception 'Invalid soccer quote batch';
  end if;
  perform 1 from public.soccer_matches where id=p_match and status='scheduled' and kickoff>now() for share;
  if not found then raise exception 'Soccer match is unavailable'; end if;
  insert into private.soccer_quote_batches as b values (p_match,'the-odds-api',p_book,p_market,p_observed)
  on conflict (match_id,provider,book,market) do update set observed_at=excluded.observed_at
    where b.observed_at < excluded.observed_at;
  if not found then return 0; end if;

  insert into public.soccer_quotes(match_id,player_id,provider,book,market,period,card_unit,line,over_price,under_price,source_url,observed_at,retrieved_at)
  select p_match,q.player_id,'the-odds-api',p_book,p_market,'regulation',q.card_unit,
         q.line,q.over_price,q.under_price,p_source,p_observed,now()
  from jsonb_to_recordset(p_quotes) as q(player_id uuid,card_unit text,line numeric,over_price integer,under_price integer);
  get diagnostics affected = row_count;
  return affected;
end $$;
revoke all on function public.ingest_soccer_quotes(uuid,text,timestamptz,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.ingest_soccer_quotes(uuid,text,timestamptz,text,jsonb,text) to service_role;

create or replace function private.create_member_soccer_lay(p_title text,p_legs jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  leg jsonb; chosen record; family text; families text[]:='{}';
  keys text[]:='{}'; snapshot jsonb:='[]'; first_tip timestamptz; result uuid; owner_id uuid:=auth.uid();
begin
  if owner_id is null or private.has_membership() is distinct from true
     or private.age_member_allowed() is distinct from true then
    raise exception 'Active age-eligible membership required';
  end if;
  if p_title is null or length(btrim(p_title)) not between 1 and 80
     or jsonb_typeof(p_legs) is distinct from 'array' or jsonb_array_length(p_legs) not between 2 and 12 then
    raise exception 'Choose two to twelve legs and a name under 80 characters';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(owner_id::text,31));
  for leg in select value from jsonb_array_elements(p_legs) loop
    if coalesce(leg->>'side','') not in ('over','under') or coalesce(leg->>'quote_id','') !~
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Invalid soccer leg';
    end if;
    select q.*, g.kickoff, h.name home, a.name away, p.name player_name, g.competition_key
      into chosen
    from public.soccer_quotes q
    join private.soccer_quote_batches b using(match_id,provider,book,market,observed_at)
    join public.soccer_matches g on g.id=q.match_id
    join public.soccer_teams h on h.id=g.home_team_id
    join public.soccer_teams a on a.id=g.away_team_id
    left join public.soccer_players p on p.id=q.player_id
    where q.id=(leg->>'quote_id')::uuid and q.provider='the-odds-api' and q.book in ('FanDuel','DraftKings')
      and q.observed_at between now()-interval '3 hours' and now()
      and g.status='scheduled' and g.kickoff>clock_timestamp()
    for share of b,g;
    if not found then raise exception 'Soccer line is no longer current'; end if;

    family:=concat_ws('|','soccer',chosen.match_id,chosen.market,coalesce(chosen.player_id::text,'match'));
    if family=any(families) then raise exception 'Choose one soccer line per match, player and market'; end if;
    families:=array_append(families,family);
    keys:=array_append(keys,concat_ws('|',family,trim_scale(chosen.line),leg->>'side'));
    snapshot:=snapshot||jsonb_build_array(jsonb_build_object(
      'game_id',chosen.match_id,'game',chosen.away||' @ '||chosen.home,'tipoff',chosen.kickoff,
      'sport','soccer','competition',chosen.competition_key,'player',coalesce(chosen.player_name,'Match'),
      'athlete_id',chosen.player_id,'market',chosen.market,'period',chosen.period,'card_unit',chosen.card_unit,
      'line',chosen.line,'side',leg->>'side','book',chosen.book,'quoted_at',chosen.observed_at,
      'price',case when leg->>'side'='over' then chosen.over_price else chosen.under_price end));
    first_tip:=least(first_tip,chosen.kickoff);
  end loop;
  select array_agg(k order by k) into keys from unnest(keys) k;
  if first_tip<=clock_timestamp() then raise exception 'Soccer match has started'; end if;
  if (select count(*) from public.member_prop_lays where user_id=owner_id)>=200
    and not exists(select 1 from public.member_prop_lays where user_id=owner_id and leg_keys=keys) then
    raise exception 'You have 200 saved lays. Delete one to save another';
  end if;
  insert into public.member_prop_lays(user_id,title,leg_keys,legs,first_tipoff)
  values(owner_id,btrim(p_title),keys,snapshot,first_tip)
  on conflict(user_id,leg_keys) do update set title=excluded.title,legs=excluded.legs,first_tipoff=excluded.first_tipoff
  returning id into result;
  return result;
end $$;
drop function public.current_soccer_lay_quotes();
create function public.current_soccer_lay_quotes()
returns table(quote_id uuid, game text, market text, player text, line numeric,
  over_price integer, under_price integer, observed_at timestamptz, kickoff timestamptz, book text)
language sql stable security definer set search_path='' as $$
  select q.id, a.name||' @ '||h.name, q.market, p.name, q.line,
    q.over_price, q.under_price, q.observed_at, g.kickoff, q.book
  from public.soccer_quotes q
  join private.soccer_quote_batches b using(match_id,provider,book,market,observed_at)
  join public.soccer_matches g on g.id=q.match_id
  join public.soccer_teams h on h.id=g.home_team_id
  join public.soccer_teams a on a.id=g.away_team_id
  left join public.soccer_players p on p.id=q.player_id
  where (select auth.uid()) is not null and (select private.has_membership())
    and (select private.age_member_allowed())
    and g.status='scheduled' and g.kickoff>now()
    and q.provider='the-odds-api' and q.book in ('FanDuel','DraftKings')
    and q.observed_at between now()-interval '3 hours' and now()
  order by g.kickoff,q.match_id,q.market,q.player_id,q.line,q.id limit 250
$$;
revoke all on function public.current_soccer_lay_quotes() from public,anon,authenticated;
grant execute on function public.current_soccer_lay_quotes() to authenticated;
commit;

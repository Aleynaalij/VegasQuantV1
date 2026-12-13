-- Soccer legs in saved prop lays (Mike, Dec 13). Members can add Premier League player props from
-- the Soccer desk's Prop Finder to the lay slip and save them to My lays.
--  * Markets: anytime goalscorer (saved as over 0.5 goals: the same outcome), shots on target over,
--    assists over. Over only: the desk shows no under prices. Goal-or-assist is not accepted.
--  * Soccer props come from several books (sports_book_quotes), not FanDuel, so a soccer leg is
--    rebuilt from each book's newest snapshot for the match and market inside the last 24 hours
--    (the desk's PROPS_MAX_AGE) and saved at the best current price, with that book's name.
--    Prices are never taken from the client.
--  * Player names match the way the desk groups them (best-price.ts playerKey): accents, case,
--    periods and apostrophes, a Jr/Sr/II-IV suffix and extra spaces are folded, so a book that
--    spells "Joao Pedro" counts for the "João Pedro" the desk shows.
--  * The match must be a soccer game that has not started, kicks off within 7 days, and is not
--    final, live, postponed, suspended or cancelled.
--  * Every NBA, NHL and NFL check is unchanged; their legs are still saved as FanDuel.
-- The patch first checks the function's body hash against the reviewed baseline (production on
-- Dec 13) and that every expected fragment appears exactly once, so a drifted definition stops the
-- migration instead of being overwritten.
begin;

create or replace function pg_temp.patch(f text, baseline text, pairs text[]) returns void language plpgsql as $$
declare d text; i int; hits int;
begin
  if (select encode(sha256(convert_to(btrim(prosrc),'UTF8')),'hex') from pg_proc where oid=f::regprocedure)
     is distinct from baseline then
    raise exception '% changed; review the soccer prop lays patch (baseline)', f;
  end if;
  select pg_get_functiondef(f::regprocedure) into d;
  for i in 1..array_length(pairs,1) by 2 loop
    hits := (length(d) - length(replace(d, pairs[i], ''))) / length(pairs[i]);
    if hits <> 1 then
      raise exception '% changed; review the soccer prop lays patch (%)', f, left(pairs[i],60);
    end if;
    d := replace(d, pairs[i], pairs[i+1]);
  end loop;
  execute d;
end $$;

-- Mirror of best-price.ts playerKey. Server-only.
create or replace function private.prop_player_key(p text) returns text
language sql immutable set search_path='' as $$
  select trim(regexp_replace(regexp_replace(regexp_replace(lower(
    regexp_replace(normalize(p, NFKD), '[' || chr(768) || '-' || chr(879) || ']', '', 'g')),
    '[.''’]', '', 'g'), '\s+(jr|sr|ii|iii|iv)$', ''), '\s+', ' ', 'g'))
$$;
revoke all on function private.prop_player_key(text) from public, anon, authenticated;

select pg_temp.patch('private.create_member_prop_lay(text,jsonb)',
 '8738a1e1057a375b1f01e7519d2f0120ef35b3cd8ffa583861bbba11cb20ad83', array[
  -- The book a leg is saved at: FanDuel for every sport but soccer.
  $q$ snapshot jsonb:='[]';$q$,
  $q$ bk text; snapshot jsonb:='[]';$q$,

  $q$  if sport not in ('nba','nhl','nfl') or market is null or side is null$q$,
  $q$  if sport not in ('nba','nhl','nfl','soccer') or market is null or side is null$q$,

  $q$   or (sport='nfl' and market not in ('player_pass_yds','player_rush_yds','player_reception_yds'))$q$,
  $q$   or (sport='nfl' and market not in ('player_pass_yds','player_rush_yds','player_reception_yds'))
   or (sport='soccer' and (market not in ('player_goal_scorer_anytime','player_shots_on_target','player_assists') or side<>'over'))$q$,

  $q$  o:=null;$q$,
  $q$  o:=null; bk:='FanDuel';$q$,

  -- Soccer branch, ahead of the NHL branch (the final else).
  $q$  else
   select h.start_time,h.payload into g from public.sports_games h
    where h.id=gid and h.sport='nhl'$q$,
  $q$  elsif sport='soccer' then
   select h.start_time,h.payload into g from public.sports_games h
    where h.id=gid and h.sport='soccer' and h.start_time>now() and h.start_time<=now()+interval '7 days'
     and h.payload->'completed'='false'::jsonb and h.payload->'start_time_tbd'='false'::jsonb
     and coalesce(h.payload->>'status','') !~* 'FINAL|CANCEL|POSTPON|SUSPEND|IN_PROGRESS|LIVE|HALF';
   if not found then raise exception 'Choose legs from games that have not started'; end if;
   -- Anytime goalscorer is the same outcome as over 0.5 goals; any other line is not that market.
   if leg->>'market'='player_goal_scorer_anytime' and line<>0.5 then raise exception 'A selected leg is not valid'; end if;
   -- Each book's newest snapshot for this match and market from the last 24 hours, then the
   -- best price any of them quotes for this exact player and line.
   select s.book, s.observed_at, x.price into snap
    from (
     select distinct on (q.book) q.book, q.observed_at, q.payload
     from public.sports_book_quotes q
     where q.game_id=gid and q.market=leg->>'market' and q.payload->>'market'=leg->>'market'
      and q.observed_at<=now() and q.observed_at>now()-interval '24 hours'
     order by q.book, q.observed_at desc, q.id desc
    ) s
    cross join lateral (
     select (v->>'price')::int as price
     from jsonb_array_elements(case when jsonb_typeof(s.payload->'outcomes')='array' then s.payload->'outcomes' else '[]'::jsonb end) v
     where private.prop_player_key(v->>'description')=private.prop_player_key(player)
      and jsonb_typeof(v->'price')='number' and (v->>'price') ~ '^-?[0-9]{3,6}$'
      and abs((v->>'price')::int) between 100 and 100000
      and case when leg->>'market'='player_goal_scorer_anytime'
           then v->>'name'='Yes' and jsonb_typeof(v->'point') is distinct from 'number'
           else v->>'name'='Over' and jsonb_typeof(v->'point')='number' and (v->>'point')::numeric=line end
     order by (v->>'price')::int desc
     limit 1
    ) x
    order by x.price desc, s.book
    limit 1;
   if found then o:=jsonb_build_object('price',snap.price); bk:=snap.book; quoted:=snap.observed_at; end if;
   kickoff:=g.start_time; teams:=(g.payload#>>'{home,name}')||' v '||(g.payload#>>'{away,name}'); athlete:=null;
  else
   select h.start_time,h.payload into g from public.sports_games h
    where h.id=gid and h.sport='nhl'$q$,

  $q$'price',price,'book','FanDuel','quoted_at',quoted$q$,
  $q$'price',price,'book',bk,'quoted_at',quoted$q$
]);

commit;

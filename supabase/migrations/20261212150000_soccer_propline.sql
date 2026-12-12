-- Soccer book comparisons only. No changes to grading, access or caps.
begin;

alter table public.sports_book_quotes drop constraint sports_book_quotes_market_check;
alter table public.sports_book_quotes add constraint sports_book_quotes_market_check
  check (market in ('h2h','spreads','totals','player_points','player_goals','player_goal_scorer_anytime','player_shots_on_target','player_assists','goal_or_assist'));

create function pg_temp.patch_soccer_combined(f text, pairs text[]) returns void language plpgsql as $$
declare d text; i int;
begin
  select pg_get_functiondef(f::regprocedure) into d;
  for i in 1..array_length(pairs,1) by 2 loop
    if position(pairs[i] in d) = 0 then
      raise exception '% changed; review the soccer props patch (%)', f, left(pairs[i],60);
    end if;
    d := replace(d, pairs[i], pairs[i+1]);
  end loop;
  execute d;
end $$;

select pg_temp.patch_soccer_combined('private.ingest_sports_books(jsonb)', array[

  $q$or (v_sport='soccer' and coalesce(m,'') not in ('h2h','totals','player_goal_scorer_anytime','player_shots_on_target','player_assists'))$q$,
  $q$or (v_sport='soccer' and coalesce(m,'') not in ('h2h','totals','player_goal_scorer_anytime','player_shots_on_target','player_assists','goal_or_assist'))$q$,
  $q$if r->>'book' not in ('DraftKings','BetMGM','Caesars','BetRivers','Fanatics')$q$,
  $q$if (case when v_sport='soccer' and m='goal_or_assist'
      then r->>'book' not in ('FanDuel','Fanatics') or coalesce((g.payload->>'start_time_tbd')::boolean,true)
        or coalesce(g.payload->>'status','') not in ('SCHEDULED','STATUS_SCHEDULED')
        or coalesce((g.payload->>'completed')::boolean,true)
      else r->>'book' not in ('DraftKings','BetMGM','Caesars','BetRivers','Fanatics') end)$q$,
  $q$if jsonb_typeof(o->'price')$q$,
  $q$if m='goal_or_assist' and (o->>'name' is distinct from 'Yes' or nullif(trim(o->>'description'),'') is null
    or o ? 'point' or coalesce(o->>'event_id','') !~ '^[0-9]+$'
    or o->>'provider_updated_at' is null
    or (o->>'provider_updated_at')::timestamptz not between (r->>'observed_at')::timestamptz - interval '30 minutes' and (r->>'observed_at')::timestamptz)
    then raise exception 'Invalid combined quote'; end if;
   if jsonb_typeof(o->'price')$q$
]);
alter table public.sports_book_quotes drop constraint sports_book_quotes_book_check;
alter table public.sports_book_quotes add constraint sports_book_quotes_book_check check (
  case when market='goal_or_assist' then book in ('FanDuel','Fanatics')
  else book in ('DraftKings','BetMGM','Caesars','BetRivers','Fanatics') end
);
commit;

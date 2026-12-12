-- Comparison prices only. Preserve the combined-market rules and all other sports.
begin;
do $patch$
declare
  d text := pg_get_functiondef('private.ingest_sports_books(jsonb)'::regprocedure);
  guard text := $q$case when v_sport='soccer' and m='goal_or_assist'$q$;
  validation text := $q$if m='goal_or_assist' and (o->>'name' is distinct from 'Yes'$q$;
begin
  if array_length(string_to_array(d,guard),1) <> 2 or
     array_length(string_to_array(d,validation),1) <> 2 then
    raise exception 'Unexpected sports book ingestion definition';
  end if;
  d := replace(d, guard, $q$case when v_sport='soccer' and m='player_assists' and r->>'book'='FanDuel'
      then coalesce((g.payload->>'start_time_tbd')::boolean,true)
        or coalesce(g.payload->>'status','') not in ('SCHEDULED','STATUS_SCHEDULED')
        or coalesce((g.payload->>'completed')::boolean,true)
      when v_sport='soccer' and m='goal_or_assist'$q$);
  d := replace(d, validation, $q$if m='player_assists' and r->>'book'='FanDuel' and (
       coalesce(o->>'name','') not in ('Over','Under')
       or jsonb_typeof(o->'description') is distinct from 'string'
       or nullif(trim(o->>'description'),'') is null
       or o->>'provider_updated_at' is null
       or (o->>'provider_updated_at')::timestamptz not between (r->>'observed_at')::timestamptz - interval '30 minutes' and (r->>'observed_at')::timestamptz
       or jsonb_typeof(o->'point') is distinct from 'number'
       or (o->>'point')::numeric < 0.5 or mod((o->>'point')::numeric,1) <> 0.5)
     then raise exception 'Invalid assist quote'; end if;
   $q$ || validation);
  execute d;
end $patch$;

alter table public.sports_book_quotes drop constraint sports_book_quotes_book_check;
alter table public.sports_book_quotes add constraint sports_book_quotes_book_check check (
  case when market='goal_or_assist' then book in ('FanDuel','Fanatics')
       when market='player_assists' and book='FanDuel' then true
       else book in ('DraftKings','BetMGM','Caesars','BetRivers','Fanatics') end
);
commit;

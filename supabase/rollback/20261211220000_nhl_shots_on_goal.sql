-- Rollback of NHL shots on goal. Turn NHL_SOG_ENABLED off (or redeploy the previous sports-sync) first,
-- so the collector stops asking for the fourth market before ingest refuses it.
-- Restores the three-market ingest, the 3-credit pull limit and the two-market NHL Save. Saved lays
-- and stored quotes are kept (history is never deleted). The grader keeps returning PENDING for SOG,
-- so a stored shots quote can never be graded as goals.
begin;

create or replace function pg_temp.patch(f text, baseline text, pairs text[]) returns void language plpgsql as $$
declare d text; i int; hits int;
begin
  if (select encode(sha256(convert_to(btrim(prosrc),'UTF8')),'hex') from pg_proc where oid=f::regprocedure)
     is distinct from baseline then
    raise exception '% changed; review the NHL shots on goal rollback (baseline)', f;
  end if;
  select pg_get_functiondef(f::regprocedure) into d;
  for i in 1..array_length(pairs,1) by 2 loop
    hits := (length(d) - length(replace(d, pairs[i], ''))) / length(pairs[i]);
    if hits <> 1 then
      raise exception '% changed; review the NHL shots on goal rollback (%)', f, left(pairs[i],60);
    end if;
    d := replace(d, pairs[i], pairs[i+1]);
  end loop;
  execute d;
end $$;

select pg_temp.patch('private.ingest_sports(jsonb)',
 'ed930be4049ae8be459f56746a86c594771f6ee17ec9c9ec219f63ec408d4142', array[
  $q$'player_points','player_goals','player_shots_on_goal','player_goal_scorer_anytime'))$q$,
  $q$'player_points','player_goals','player_goal_scorer_anytime'))$q$,
  $q$(m in ('totals','player_points','player_goals','player_shots_on_goal') and$q$,
  $q$(m in ('totals','player_points','player_goals') and$q$,
  $q$or (m='player_shots_on_goal' and (jsonb_typeof(r->'line') is distinct from 'number' or (r->>'line')::numeric not between 0 and 1000 or length(btrim(coalesce(r->>'player',''))) not between 2 and 60 or g.payload->'completed' is distinct from 'false'::jsonb or coalesce(g.payload->>'status','') ~* 'FINAL|CANCEL|POSTPON|SUSPEND|IN_PROGRESS|LIVE'))
   or (m='player_goal_scorer_anytime' and r->>'direction' is distinct from 'Yes')$q$,
  $q$or (m='player_goal_scorer_anytime' and r->>'direction' is distinct from 'Yes')$q$
]);

select pg_temp.patch('public.sports_reserve_credits(text,integer)',
 'ea496f1f2fca0b30ab98a3c4ff8664492a49ac3c759a0f0f1de423775b6d2830', array[
  $q$if p_cost not between 1 and (case when p_sport='nhl' then 4 else 3 end) then$q$,
  $q$if p_cost not between 1 and 3 then$q$
]);

select pg_temp.patch('private.create_member_prop_lay(text,jsonb)',
 'a77f58b3e0794cbf91f0e2d06e5ba844aa2d216d4d98ca160dc2d598c52c1581', array[
  $q$(sport='nhl' and market not in ('player_points','player_goals','player_shots_on_goal'))$q$,
  $q$(sport='nhl' and market not in ('player_points','player_goals'))$q$,
  $q$   if market='player_shots_on_goal' and not exists (
    select 1 from public.sports_markets m
    where m.game_id=gid and m.payload->>'market'=market and m.payload->>'sport'='nhl'
     and m.payload->>'book'='FanDuel' and m.observed_at=snap.newest and m.expires_at>now()
     and m.payload->>'period'='full_game' and m.payload->>'settlement'='skater_stats_excluding_shootout'
     and m.payload#>>'{source,url}' like 'https://%' and trim(m.payload->>'player')=player
     and m.payload->'line'=to_jsonb(line)
     and jsonb_typeof(m.payload->'odds')='number' and (m.payload->>'odds') ~ '^-?[0-9]{3,6}$'
     and abs((m.payload->>'odds')::int) between 100 and 100000
    having count(*) filter (where lower(m.payload->>'direction')='over')=1
       and count(*) filter (where lower(m.payload->>'direction')='under')=1
   ) then raise exception 'Both current shots-on-goal prices are required. Refresh and try again';end if;
   select jsonb_build_object('price', m.payload->'odds','athlete_id',m.payload->>'athlete_id') into o$q$,
  $q$   select jsonb_build_object('price', m.payload->'odds','athlete_id',m.payload->>'athlete_id') into o$q$
]);

commit;

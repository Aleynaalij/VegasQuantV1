-- NHL shots on goal (port of #357 onto today's writers). FanDuel full-game player shots on goal,
-- over/under, pregame only. Overtime counts; shootout attempts do not.
--  * ingest_sports accepts player_shots_on_goal for NHL with a numeric 0-1000 line, a 2-60 character
--    player name, and a game that is neither live nor final. Every other sport check is unchanged.
--  * sports_reserve_credits lets one NHL event pull cost 4 credits (four player markets). The NHL
--    300 cap, college 50, soccer 40 and the >1000 account reserve are unchanged.
--  * Save (create_member_prop_lay) accepts NHL SOG only when the newest FanDuel snapshot holds exactly
--    one Over and one Under at the chosen line: a one-sided or duplicated quote is not saved.
--  * Shots rows count only from the game's latest prop pull (the #386 receipt in
--    nhl_scorer_snapshots): sports_home hides, and Save refuses, an earlier pair once a later
--    successful pull has withdrawn the whole shots market.
--  * sports_grade_market returns PENDING for SOG: no shots result backs grading yet, and the player
--    branch would otherwise read goals.
-- Each patch first checks the function's body hash against the reviewed baseline (today's
-- production) and that every expected fragment appears exactly once, so a drifted writer stops the
-- migration instead of being overwritten.
begin;

create or replace function pg_temp.patch(f text, baseline text, pairs text[]) returns void language plpgsql as $$
declare d text; i int; hits int;
begin
  if (select encode(sha256(convert_to(btrim(prosrc),'UTF8')),'hex') from pg_proc where oid=f::regprocedure)
     is distinct from baseline then
    raise exception '% changed; review the NHL shots on goal patch (baseline)', f;
  end if;
  select pg_get_functiondef(f::regprocedure) into d;
  for i in 1..array_length(pairs,1) by 2 loop
    hits := (length(d) - length(replace(d, pairs[i], ''))) / length(pairs[i]);
    if hits <> 1 then
      raise exception '% changed; review the NHL shots on goal patch (%)', f, left(pairs[i],60);
    end if;
    d := replace(d, pairs[i], pairs[i+1]);
  end loop;
  execute d;
end $$;

select pg_temp.patch('private.ingest_sports(jsonb)',
 'ba87b40037bb097bb2ed94a22b53332b08f35dd91391968fa431d65d012ffcd2', array[
  $q$'player_points','player_goals','player_goal_scorer_anytime'))$q$,
  $q$'player_points','player_goals','player_shots_on_goal','player_goal_scorer_anytime'))$q$,
  $q$(m in ('totals','player_points','player_goals') and$q$,
  $q$(m in ('totals','player_points','player_goals','player_shots_on_goal') and$q$,
  $q$or (m='player_goal_scorer_anytime' and r->>'direction' is distinct from 'Yes')$q$,
  $q$or (m='player_shots_on_goal' and (jsonb_typeof(r->'line') is distinct from 'number' or (r->>'line')::numeric not between 0 and 1000 or length(btrim(coalesce(r->>'player',''))) not between 2 and 60 or g.payload->'completed' is distinct from 'false'::jsonb or coalesce(g.payload->>'status','') ~* 'FINAL|CANCEL|POSTPON|SUSPEND|IN_PROGRESS|LIVE'))
   or (m='player_goal_scorer_anytime' and r->>'direction' is distinct from 'Yes')$q$
]);

select pg_temp.patch('public.sports_reserve_credits(text,integer)',
 'c7a561230a34b5a3ff34cd05cf8ac0374872503a043187c8fec035e5bbdcf450', array[
  $q$if p_cost not between 1 and 3 then$q$,
  $q$if p_cost not between 1 and (case when p_sport='nhl' then 4 else 3 end) then$q$
]);

select pg_temp.patch('private.create_member_prop_lay(text,jsonb)',
 'b0ff21b2d02c446324c344dce5564ee23211b2cd0debbb461d753f57ec7ad214', array[
  $q$(sport='nhl' and market not in ('player_points','player_goals'))$q$,
  $q$(sport='nhl' and market not in ('player_points','player_goals','player_shots_on_goal'))$q$,
  $q$   select jsonb_build_object('price', m.payload->'odds','athlete_id',m.payload->>'athlete_id') into o$q$,
  $q$   if market='player_shots_on_goal' and not exists (
    select 1 from public.sports_markets m
    where m.game_id=gid and m.payload->>'market'=market and m.payload->>'sport'='nhl'
     and m.payload->>'book'='FanDuel' and m.observed_at=snap.newest and m.expires_at>now()
     and m.payload->>'period'='full_game' and m.payload->>'settlement'='skater_stats_excluding_shootout'
     and m.payload#>>'{source,url}' like 'https://%' and trim(m.payload->>'player')=player
     and m.payload->'line'=to_jsonb(line)
     and (m.payload#>>'{source,retrieved_at}')::timestamptz=(select s.retrieved_at from public.nhl_scorer_snapshots s where s.game_id=gid)
     and jsonb_typeof(m.payload->'odds')='number' and (m.payload->>'odds') ~ '^-?[0-9]{3,6}$'
     and abs((m.payload->>'odds')::int) between 100 and 100000
    having count(*) filter (where lower(m.payload->>'direction')='over')=1
       and count(*) filter (where lower(m.payload->>'direction')='under')=1
   ) then raise exception 'Both current shots-on-goal prices are required. Refresh and try again';end if;
   select jsonb_build_object('price', m.payload->'odds','athlete_id',m.payload->>'athlete_id') into o$q$
]);

select pg_temp.patch('public.sports_home(text,integer)',
 'ab37d88be0fd2e2790f9d86815d9176c0a52b77039d4a7283742621844aa923e', array[
  $q$and l.observed_at=m.observed_at),'[]'),$q$,
  $q$and l.observed_at=m.observed_at
  where m.payload->>'market' is distinct from 'player_shots_on_goal'
   or (m.payload#>>'{source,retrieved_at}')::timestamptz=(select s.retrieved_at from public.nhl_scorer_snapshots s where s.game_id=m.game_id)),'[]'),$q$
]);

select pg_temp.patch('public.sports_grade_market(uuid)',
 '055c7e860459e38cf082cf8e947930ca42f1f16ef70f6be82eb08263a50f48d8', array[
  $q$where id=p_market;if not found then return 'PENDING';end if;$q$,
  $q$where id=p_market;if not found then return 'PENDING';end if;
 if m->>'market'='player_shots_on_goal' then return 'PENDING';end if;$q$
]);

commit;

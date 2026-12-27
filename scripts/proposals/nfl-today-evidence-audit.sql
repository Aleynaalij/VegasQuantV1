-- Offline review aid. SELECT only: run explicitly with an authorized read-only connection.
-- No member RPC, no URL/name/payload export, no production grants or mutation.
-- Coverage counts are diagnostics, never authenticated athlete/roster/availability evidence.
with upcoming as (
  select id,kickoff from public.games
  where lower(sport)='nfl' and not kickoff_tbd
    and kickoff>now() and kickoff<=now()+interval '7 days'
), active as (
  select l.leg_key,l.game_id,u.kickoff,h.player_id,h.games,
    case when l.market ~ '^Full game · [1-9][0-9]{0,2}\+ (receptions|receiving yards)$' then 'receiving'
         when l.market ~ '^Full game · [1-9][0-9]{0,2}\+ rushing yards$' then 'rushing'
         when l.market ~ '^Full game · [1-9][0-9]{0,2}\+ passing yards$' then 'passing' end family,
    r.candidates->(l.leg_index-1)#>'{research_evidence,scouting}' s
  from public.published_legs l
  join upcoming u on u.id=l.game_id
  join public.candidate_releases r on r.id=l.release_id
  left join public.leg_history h on h.leg_key=l.leg_key
  where l.kind='RESEARCH' and l.result is null and l.expires_at>now()
    and l.research_withdrawn_at is null
), injury as (
  select o.game_id,o.payload
  from public.source_observations o join upcoming u on u.id=o.game_id
  where o.kind='injury' and o.observed_at>=now()-interval '48 hours'
    and o.observed_at<=now() and o.recorded_at>=o.observed_at
    and o.recorded_at<=now()
), history_rows as (
  select a.leg_key,a.kickoff,a.player_id,a.family,h.value,h.ordinality
  from active a cross join lateral jsonb_array_elements(
    case when jsonb_typeof(a.games)='array' then a.games else '[]'::jsonb end
  ) with ordinality h(value,ordinality)
), schedule_candidates as (
  select h.leg_key,h.value,
    (select count(*) from public.games g
     where lower(g.sport)='nfl' and not g.kickoff_tbd
       and g.season::text=h.value->>'season' and g.week::text=h.value->>'week'
       and (g.home_abbreviation=h.value->>'opponent' or g.away_abbreviation=h.value->>'opponent')
       and g.kickoff<h.kickoff) n
  from history_rows h
), latest_ngs as (
  -- A snapshot hash and row identity permit a historical *candidate* join.
  -- They do not certify participation completeness, current roster, or raw-source authentication.
  select stat_type,rows from (
    select stat_type,rows,source_sha256,retrieved_at,recorded_at,
      dense_rank() over(partition by stat_type order by retrieved_at desc,recorded_at desc) recency,
      count(*) over(partition by stat_type,retrieved_at,recorded_at) ties
    from public.nfl_ngs_snapshots
    where retrieved_at<=now() and recorded_at>=retrieved_at and recorded_at<=now()
  ) ranked where recency=1 and ties=1 and source_sha256 ~ '^[a-f0-9]{64}$'
    and jsonb_typeof(rows)='array'
), ngs_rows as (
  select n.stat_type,x.r
  from latest_ngs n cross join lateral jsonb_array_elements(n.rows) x(r)
  where jsonb_typeof(x.r)='object' and x.r->>'season_type'='REG'
), ngs_candidates as (
  select h.leg_key,
    count(*) filter (where n.r is not null) matches,
    count(*) filter (where n.r is not null and (
      select count(*) from public.games g
      where lower(g.sport)='nfl' and not g.kickoff_tbd and g.kickoff<h.kickoff
      and g.season::text=h.value->>'season' and g.week::text=h.value->>'week'
      and ((g.home_abbreviation=n.r->>'team_abbr' and g.away_abbreviation=h.value->>'opponent')
        or (g.away_abbreviation=n.r->>'team_abbr' and g.home_abbreviation=h.value->>'opponent'))
    )=1) schedule_matches
  from history_rows h
  left join ngs_rows n on n.stat_type=h.family
    and n.r->>'player_gsis_id'=h.player_id
    and n.r->>'season'=h.value->>'season' and n.r->>'week'=h.value->>'week'
  group by h.leg_key,h.ordinality
)
select now() checked_at,
  (select count(*) from upcoming) upcoming_games,
  (select count(*) from active) active_legs,
  (select count(*) from active where nullif(btrim(player_id),'') is not null) history_player_id,
  (select count(*) from active where s->>'availability' is not null) legacy_availability,
  (select count(*) from active where s ? 'subjectId' or s ? 'playerId' or s ? 'player_id') subject_field_present,
  (select count(*) from active where s ? 'comparableGames' or s ? 'comparableDates') comparable_field_present,
  (select count(*) from injury) injury_rows,
  (select count(distinct game_id) from injury) games_with_injury_rows,
  (select count(*) from injury where payload ? 'player_id' or payload ? 'athlete_id'
    or payload ? 'athleteId' or payload ? 'playerId') id_field_present_injury_rows,
  (select count(*) from injury where payload ? 'coverageComplete' or payload ? 'complete'
    or payload ? 'coverage_complete') coverage_field_present,
  (select count(*) from active a where not exists(select 1 from injury i where i.game_id=a.game_id)) active_legs_without_exact_game_injury_rows,
  (select count(*) from schedule_candidates) historical_rows,
  (select count(*) from schedule_candidates where n=1) unique_schedule_candidates,
  (select count(*) from schedule_candidates where n=0) missing_schedule,
  (select count(*) from schedule_candidates where n>1) ambiguous_schedule,
  (select count(*) from schedule_candidates where value ? 'game_id' or value ? 'gameId') history_game_id_field_present,
  (select count(*) from schedule_candidates where value ? 'source_sha256' or value ? 'sourceObservationId') history_source_field_present,
  (select count(*) from ngs_candidates where matches=1) ngs_unique_player_week_candidates,
  (select count(*) from ngs_candidates where matches=1 and schedule_matches=1) ngs_unique_exact_team_opponent_schedule_candidates,
  (select count(*) from ngs_candidates where matches>1) ngs_ambiguous_player_week_candidates;

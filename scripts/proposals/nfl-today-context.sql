-- DRAFT ONLY. Not in supabase/migrations; not applied by deployment.
-- Requires independent contract/security review and exact owner release authorization.
-- Bounded read projection and private proposed evidence intake. No live writes or activation.
begin;
-- Proposal only: private, manually reviewed evidence intake. No automatic collector,
-- member writes, service-key exposure, publication changes or runtime activation.
create table private.nfl_today_matchup_evidence_v1 (
 leg_key text not null,
 game_id uuid not null,
 player_id text not null check(player_id ~ '^00-[0-9]{7}$'),
 player text not null,
 market text not null,
 season integer not null,
 week integer not null check(week between 1 and 18),
 team text not null check(team ~ '^[A-Z]{2,3}$'),
 opponent text not null check(opponent ~ '^[A-Z]{2,3}$' and opponent<>team),
 kickoff timestamptz not null,
 recorded_at timestamptz not null,
 expires_at timestamptz not null check(expires_at>recorded_at and expires_at<=kickoff and expires_at<=recorded_at+interval '8 hours'),
 rank integer not null check(rank between 1 and 32),
 rank_games integer not null check(rank_games between 3 and 17),
 allowed numeric not null check(allowed between -1000 and 1000),
 recent_game_ids uuid[] not null,
 recent_dates timestamptz[] not null,
 recent_values integer[] not null,
 recent_opportunities integer[] not null,
 comparable_game_ids uuid[] not null,
 comparable_dates timestamptz[] not null,
 comparable_values integer[] not null,
 comparable_opportunities integer[] not null,
 availability text not null check(availability in ('UNKNOWN','NO_DESIGNATION','OUT','DOUBTFUL','QUESTIONABLE','ACTIVE')),
 availability_observed_at timestamptz,
 -- Exact hashes of input bytes; not a claim of independent authentication.
 stats_sha text not null check(stats_sha ~ '^[a-f0-9]{64}$'),
 roster_sha text not null check(roster_sha ~ '^[a-f0-9]{64}$'),
 schedule_sha text not null check(schedule_sha ~ '^[a-f0-9]{64}$'),
 legs_sha text not null check(legs_sha ~ '^[a-f0-9]{64}$'),
 availability_sha text check(availability_sha ~ '^[a-f0-9]{64}$'),
 -- Full source-bound inventory stays private for independent review.
 packet jsonb not null check(jsonb_typeof(packet)='object'),
 primary key(leg_key,recorded_at),
 check(cardinality(recent_game_ids)=cardinality(recent_dates) and cardinality(recent_dates)=cardinality(recent_values) and cardinality(recent_values)=cardinality(recent_opportunities) and cardinality(recent_dates) between 1 and 5),
 check(cardinality(comparable_game_ids)=cardinality(comparable_dates) and cardinality(comparable_dates)=cardinality(comparable_values) and cardinality(comparable_values)=cardinality(comparable_opportunities) and cardinality(comparable_dates)<=17),
 check((availability='UNKNOWN' and availability_observed_at is null) or (availability<>'UNKNOWN' and availability_sha is not null and availability_observed_at is not null and availability_observed_at<=recorded_at and availability_observed_at>=recorded_at-interval '48 hours'))
);
alter table private.nfl_today_matchup_evidence_v1 enable row level security;
revoke all on private.nfl_today_matchup_evidence_v1 from public,anon,authenticated;
-- Separate reviewed-packet admission boundary, intentionally empty and not writable by
-- any app/member role. A future specifically authorized evidence reviewer must reproduce
-- source bytes and approve the exact typed row; the collector cannot self-admit.
create table private.nfl_today_reviewed_packets_v1 (
 leg_key text not null,
 recorded_at timestamptz not null,
 reviewed_at timestamptz not null check(reviewed_at>=recorded_at),
 source_manifest_sha text not null check(source_manifest_sha ~ '^[a-f0-9]{64}$'),
 reviewed_row jsonb not null check(jsonb_typeof(reviewed_row)='object'),
 primary key(leg_key,recorded_at)
);
alter table private.nfl_today_reviewed_packets_v1 enable row level security;
revoke all on private.nfl_today_reviewed_packets_v1 from public,anon,authenticated;
-- Every typed historical element must correspond to the independently reviewed raw
-- packet, and its event/athlete/team/opponent must match the canonical fixture.
-- Final and participation evidence are attested by reviewed packet intake, not by
-- elapsed time or a regex hash. No live admission writer is included.
create function private.nfl_today_history_matches(
 p_packet jsonb,p_kind text,p_ids uuid[],p_dates timestamptz[],p_values integer[],
 p_opportunities integer[],p_player text,p_season integer,p_week integer
) returns boolean language sql stable set search_path='' as $$
 select case when jsonb_typeof(p_packet->p_kind)='array' then
  jsonb_array_length(p_packet->p_kind)=cardinality(p_ids)
  and (select count(distinct past.id)=cardinality(p_ids)
   from unnest(p_ids,p_dates,p_values,p_opportunities) with ordinality h(id,kickoff,value,opportunity,ordinal)
   join public.games past on past.id=h.id and past.kickoff=h.kickoff and not past.kickoff_tbd
   cross join lateral (select p_packet->p_kind->((h.ordinal-1)::int) sample) a
   where lower(past.sport)='nfl' and past.season=p_season and past.week<p_week
    and a.sample->>'gameId'=past.id::text and a.sample->>'playerId'=p_player
    and a.sample->'final'='true'::jsonb and a.sample->>'week'=past.week::text
    and private.nfl_gate_time(a.sample->>'date')=past.kickoff
    and private.nfl_gate_number(a.sample->'value')=h.value
    and private.nfl_gate_number(a.sample->'opportunities')=h.opportunity
    and h.opportunity>0
    and ((a.sample->>'team'=past.home_abbreviation and a.sample->>'opponent'=past.away_abbreviation)
      or (a.sample->>'team'=past.away_abbreviation and a.sample->>'opponent'=past.home_abbreviation)))
 else false end;
$$;
revoke all on function private.nfl_today_history_matches(jsonb,text,uuid[],timestamptz[],integer[],integer[],text,integer,integer) from public,anon,authenticated;
-- Original source locations are never projected. A syntactically bounded recorded
-- locator is not proof that its path is public or that source bytes are authenticated.
create function private.member_nfl_today_context_v1(p_keys text[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare answer jsonb;
begin
 if auth.uid() is null or not private.has_membership() then
  raise exception using errcode='42501',message='Sign in with eligible membership to view matchup context';
 end if;
 if p_keys is null or cardinality(p_keys)>32 or exists(
  select 1 from unnest(p_keys) k where k is null or
  k !~ '^candidate:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}:[1-9][0-9]{0,2}$'
 ) then raise exception using errcode='22023',message='Use up to 32 exact published leg keys';end if;
 with requested as (select distinct unnest(p_keys) k),
 chosen as (
  select l.*, r.candidates->(l.leg_index-1) c, r.created_at, g.kickoff, g.season, g.week, g.home_abbreviation, g.away_abbreviation
  from requested k join public.published_legs l on l.leg_key=k.k
  join public.candidate_releases r on r.id=l.release_id
  join public.games g on g.id=l.game_id
  where l.leg_key='candidate:'||r.id::text||':'||l.leg_index::text
   and l.leg_index between 1 and jsonb_array_length(r.candidates)
   and lower(g.sport)='nfl' and not g.kickoff_tbd and g.kickoff>now()
   and l.kind='RESEARCH' and l.result is null and l.expires_at>now()
   and l.expires_at<=g.kickoff
   and not exists(select 1 from public.nfl_research_withdrawals w where w.leg_key=l.leg_key)
   and private.is_research_release(r.candidates)
   and exists(select 1 from private.nfl_selection_gate_decisions d
    where d.entity='research_board' and d.entity_id=r.id and d.accepted
     and d.evidence=r.candidates)
 ),
 exact as (
  select *, c#>'{research_evidence,scouting}' s,
   regexp_match(c->>'market','^Full game · ([1-9][0-9]{0,2})\+ (rushing yards|receiving yards|passing yards|receptions)$') target
  from chosen where c->>'game_id'=game_id::text and c->>'name'=name
    and c->>'market'=market and c->>'quote'=quote
    and c->>'quote_observed_at'=quote_observed_at
    and c->>'quote'=(c->>'book')||' '||case when odds>0 then '+' else '' end||odds::text
    and private.nfl_gate_number(c->'odds')=odds
    and jsonb_typeof(c->'name')='string' and length(name) between 1 and 120
    and jsonb_typeof(c->'market')='string' and length(market) between 1 and 180
    and jsonb_typeof(c->'book')='string' and length(c->>'book') between 1 and 80
    and jsonb_typeof(c->'quote')='string' and length(quote) between 1 and 120
    and jsonb_typeof(c->'quote_observed_at')='string' and length(quote_observed_at)<=40
    and jsonb_typeof(c->'odds')='number' and odds between -100000 and 100000
 )
 select coalesce(jsonb_agg(jsonb_build_object(
  'version','nfl-today-context-v1','gateAccepted',true,'withdrawn',false,
  'publishedAt',created_at,'expiresAt',expires_at,'kickoff',kickoff,
  'identity',jsonb_build_object('legKey',leg_key,'releaseId',release_id,
   'legIndex',leg_index,'gameId',game_id,'player',name,'market',market,
   'book',c->>'book','odds',c->'odds','quoteObservedAt',quote_observed_at),
  'quoteMatchCount',q.n,'quoteReceipt',case when q.n=1 then q.receipts->0 else null end,
  'verifiedMatchup',case when q.n=1 then m.context else null end,
  'scouting',jsonb_build_object(
   'hold',case when jsonb_typeof(s->'hold')='boolean' then s->'hold' else null end,'risky',case when jsonb_typeof(s->'risky')='boolean' then s->'risky' else null end,'volume',case when jsonb_typeof(s->'volume')='number' and private.nfl_gate_number(s->'volume') between 0 and 1000 then s->'volume' else null end,
   'availability',case when jsonb_typeof(s->'availability')='string' and length(s->>'availability') between 1 and 80
    and upper(btrim(s->>'availability')) in ('Q','O','D','IR','PUP','OUT','DOUBTFUL','QUESTIONABLE','INACTIVE','INJURED RESERVE','SUSPENDED','PHYSICALLY UNABLE TO PERFORM','ACTIVE','AVAILABLE','HEALTHY','PROBABLE')
    then upper(btrim(s->>'availability')) else null end,
   'comparableSample',case when jsonb_typeof(s->'comparableSample')='number' and private.nfl_gate_number(s->'comparableSample') between 0 and 1000 then s->'comparableSample' else null end,
   'matchup',jsonb_build_object('rank',case when jsonb_typeof(s#>'{matchup,rank}')='number' and private.nfl_gate_number(s#>'{matchup,rank}') between 0 and 1000 then s#>'{matchup,rank}' else null end,'of',case when jsonb_typeof(s#>'{matchup,of}')='number' and private.nfl_gate_number(s#>'{matchup,of}') between 0 and 1000 then s#>'{matchup,of}' else null end,
     'games',case when jsonb_typeof(s#>'{matchup,games}')='number' and private.nfl_gate_number(s#>'{matchup,games}') between 0 and 1000 then s#>'{matchup,games}' else null end,'allowed',case when jsonb_typeof(s#>'{matchup,allowed}')='number' and private.nfl_gate_number(s#>'{matchup,allowed}') between 0 and 1000 then s#>'{matchup,allowed}' else null end)
  )
 ) order by leg_key),'[]'::jsonb) into answer
 from exact e cross join lateral (
  select count(*) n,jsonb_agg(jsonb_build_object(
   'id',o.id,'observedAt',o.observed_at,'recordedAt',o.recorded_at,
   'fingerprint',case when o.fingerprint ~ '^[a-f0-9]{64}$' then o.fingerprint else null end,
   'sourceRecorded',coalesce(length(o.source) between 9 and 1200 and o.source ~ '^https://[^[:space:]]+$',false),
   'isLatest',not exists(select 1 from public.source_observations newer
    where newer.game_id=o.game_id and newer.kind='odds'
     and newer.payload->>'book'=o.payload->>'book'
     and newer.payload->>'market'=o.payload->>'market'
     and newer.id<>o.id and (newer.recorded_at>=o.recorded_at or newer.observed_at>=o.observed_at)),
   'matchesCurrentPrice',(select count(*)=1 and bool_and(
    b.price=e.odds and b.point=target[1]::numeric-0.5 and b.kickoff=e.kickoff
    and b.observed_at>=o.observed_at and b.observed_at<=now()
    and b.updated_at>=b.observed_at and b.updated_at<=now()
    and b.observed_at>=now()-interval '8 hours'
    and b.updated_at>=now()-interval '8 hours')
    from public.leg_book_prices b where b.leg_key=e.leg_key and b.book=e.c->>'book')
   ) order by o.id) receipts
  from public.source_observations o
  where target is not null and o.game_id=e.game_id and o.kind='odds'
   and o.observed_at=private.nfl_gate_time(e.quote_observed_at)
   and o.recorded_at<=e.created_at
   and o.payload->>'book'=e.c->>'book'
   and o.payload->>'market' in (
    case target[2] when 'rushing yards' then 'player_rush_yds'
      when 'receiving yards' then 'player_reception_yds'
      when 'passing yards' then 'player_pass_yds' else 'player_receptions' end,
    (case target[2] when 'rushing yards' then 'player_rush_yds'
      when 'receiving yards' then 'player_reception_yds'
      when 'passing yards' then 'player_pass_yds' else 'player_receptions' end)||'_alternate')
   and (select count(*) from jsonb_array_elements(
    case when jsonb_typeof(o.payload->'outcomes')='array' then o.payload->'outcomes' else '[]'::jsonb end) x
    where x->>'description'=e.name and x->>'name'='Over'
     and private.nfl_gate_number(x->'point')=target[1]::numeric-0.5
     and private.nfl_gate_number(x->'price')=e.odds)=1
 ) q
 left join lateral (
  select jsonb_build_object(
   'version','source-matchup-v1','recordedAt',x.recorded_at,'expiresAt',x.expires_at,
   'rank',x.rank,'of',32,'games',x.rank_games,'allowed',x.allowed,
   'recentDates',x.recent_dates,'recentValues',x.recent_values,'recentOpportunities',x.recent_opportunities,
   'comparableDates',x.comparable_dates,'comparableValues',x.comparable_values,
   'comparableOpportunities',x.comparable_opportunities,
   'availability',x.availability,'availabilityObservedAt',x.availability_observed_at
  ) context
  from private.nfl_today_matchup_evidence_v1 x
  where x.leg_key=e.leg_key and x.game_id=e.game_id and x.player=e.name
   and x.market=e.market and x.season=e.season and x.week=e.week and x.kickoff=e.kickoff
   and ((x.team=e.home_abbreviation and x.opponent=e.away_abbreviation)
     or (x.team=e.away_abbreviation and x.opponent=e.home_abbreviation))
   and (select count(*)=1 and bool_and(h.player_id=x.player_id) from public.leg_history h where h.leg_key=e.leg_key)
   and x.recorded_at<=now() and x.expires_at>now()
   and exists(select 1 from private.nfl_today_reviewed_packets_v1 a
    where a.leg_key=x.leg_key and a.recorded_at=x.recorded_at
     and a.reviewed_at<=now() and a.reviewed_at<x.expires_at
     and a.reviewed_row=to_jsonb(x)
     and a.source_manifest_sha=x.packet#>>'{receipts,sourceManifest}')
   and x.packet->>'playerId'=x.player_id
   and x.packet->>'gameId'=x.game_id::text
   and x.packet->>'legKey'=x.leg_key
   and x.packet->>'market'=x.market
   and x.packet#>>'{receipts,stats}'=x.stats_sha and x.packet#>>'{receipts,roster}'=x.roster_sha
   and x.packet#>>'{receipts,schedule}'=x.schedule_sha and x.packet#>>'{receipts,legs}'=x.legs_sha
   and x.packet#>>'{receipts,availability}' is not distinct from x.availability_sha
   and private.nfl_today_history_matches(x.packet,'recent',x.recent_game_ids,x.recent_dates,x.recent_values,x.recent_opportunities,x.player_id,x.season,x.week)
   and private.nfl_today_history_matches(x.packet,'comparables',x.comparable_game_ids,x.comparable_dates,x.comparable_values,x.comparable_opportunities,x.player_id,x.season,x.week)
   and not exists(select 1 from private.nfl_today_matchup_evidence_v1 newer
    where newer.leg_key=x.leg_key and newer.recorded_at>x.recorded_at)
 ) m on true;
 return answer;
end $$;
revoke all on function private.member_nfl_today_context_v1(text[]) from public,anon,authenticated;
grant execute on function private.member_nfl_today_context_v1(text[]) to authenticated;
create function public.member_nfl_today_context_v1(p_keys text[])
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.member_nfl_today_context_v1(p_keys);
$$;
revoke all on function public.member_nfl_today_context_v1(text[]) from public,anon,authenticated;
grant execute on function public.member_nfl_today_context_v1(text[]) to authenticated;
commit;

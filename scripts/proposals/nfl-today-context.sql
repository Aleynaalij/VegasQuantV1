-- DRAFT ONLY. Not in supabase/migrations; not applied by deployment.
-- Requires independent contract/security review and exact owner release authorization.
-- Bounded read projection over existing records. No producer, action, write or policy changes.
begin;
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
  select l.*, r.candidates->(l.leg_index-1) c, r.created_at, g.kickoff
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
 )
 select coalesce(jsonb_agg(jsonb_build_object(
  'version','nfl-today-context-v1','gateAccepted',true,'withdrawn',false,
  'publishedAt',created_at,'expiresAt',expires_at,'kickoff',kickoff,
  'identity',jsonb_build_object('legKey',leg_key,'releaseId',release_id,
   'legIndex',leg_index,'gameId',game_id,'player',name,'market',market,
   'book',c->>'book','odds',c->'odds','quoteObservedAt',quote_observed_at),
  'quoteMatchCount',q.n,'quoteReceipt',case when q.n=1 then q.receipts->0 else null end,
  'scouting',jsonb_build_object(
   'hold',s->'hold','risky',s->'risky','volume',s->'volume',
   'availability',s->'availability','injurySource',s->'injurySource',
   'comparableSample',s->'comparableSample',
   'matchup',jsonb_build_object('rank',s#>'{matchup,rank}','of',s#>'{matchup,of}',
     'games',s#>'{matchup,games}','allowed',s#>'{matchup,allowed}')
  )
 ) order by leg_key),'[]'::jsonb) into answer
 from exact e cross join lateral (
  select count(*) n,jsonb_agg(jsonb_build_object(
   'id',o.id,'observedAt',o.observed_at,'recordedAt',o.recorded_at,
   'fingerprint',o.fingerprint,'sourceUrl',o.source,
   'isLatest',not exists(select 1 from public.source_observations newer
    where newer.game_id=o.game_id and newer.kind='odds'
     and newer.payload->>'book'=o.payload->>'book'
     and newer.payload->>'market'=o.payload->>'market'
     and newer.recorded_at>o.recorded_at)) order by o.id) receipts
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
 ) q;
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

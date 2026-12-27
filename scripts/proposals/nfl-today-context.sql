-- DRAFT ONLY. Not in supabase/migrations; not applied by deployment.
-- Requires independent contract/security review and exact owner release authorization.
-- Bounded read projection over existing records. No producer, action, write or policy changes.
begin;
create function private.nfl_today_public_url_v1(v text)
returns text language sql immutable set search_path='' as $safe$
 select case when length(v)<=1200 and v ~
 '^https://(www[.]nfl[.]com|nfl[.]com|static[.]www[.]nfl[.]com|github[.]com|raw[.]githubusercontent[.]com|api[.]weather[.]gov|www[.]espn[.]com|site[.]api[.]espn[.]com)/[A-Za-z0-9/._~%+-]*(\?event=[0-9]+)?$'
 and (position('?' in v)=0 or v like 'https://site.api.espn.com/%') then v else null end;
$safe$;
revoke all on function private.nfl_today_public_url_v1(text) from public,anon,authenticated;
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
  'scouting',jsonb_build_object(
   'hold',case when jsonb_typeof(s->'hold')='boolean' then s->'hold' else null end,'risky',case when jsonb_typeof(s->'risky')='boolean' then s->'risky' else null end,'volume',case when jsonb_typeof(s->'volume')='number' and private.nfl_gate_number(s->'volume') between 0 and 1000 then s->'volume' else null end,
   'availability',case when jsonb_typeof(s->'availability')='string' and length(s->>'availability') between 1 and 80 and (s->>'availability') !~ '[[:cntrl:]]' then s->'availability' else null end,'injurySource',to_jsonb(private.nfl_today_public_url_v1(s->>'injurySource')),
   'comparableSample',case when jsonb_typeof(s->'comparableSample')='number' and private.nfl_gate_number(s->'comparableSample') between 0 and 1000 then s->'comparableSample' else null end,
   'matchup',jsonb_build_object('rank',case when jsonb_typeof(s#>'{matchup,rank}')='number' and private.nfl_gate_number(s#>'{matchup,rank}') between 0 and 1000 then s#>'{matchup,rank}' else null end,'of',case when jsonb_typeof(s#>'{matchup,of}')='number' and private.nfl_gate_number(s#>'{matchup,of}') between 0 and 1000 then s#>'{matchup,of}' else null end,
     'games',case when jsonb_typeof(s#>'{matchup,games}')='number' and private.nfl_gate_number(s#>'{matchup,games}') between 0 and 1000 then s#>'{matchup,games}' else null end,'allowed',case when jsonb_typeof(s#>'{matchup,allowed}')='number' and private.nfl_gate_number(s#>'{matchup,allowed}') between 0 and 1000 then s#>'{matchup,allowed}' else null end)
  )
 ) order by leg_key),'[]'::jsonb) into answer
 from exact e cross join lateral (
  select count(*) n,jsonb_agg(jsonb_build_object(
   'id',o.id,'observedAt',o.observed_at,'recordedAt',o.recorded_at,
   'fingerprint',case when o.fingerprint ~ '^[a-f0-9]{64}$' then o.fingerprint else null end,'sourceUrl',private.nfl_today_public_url_v1(o.source),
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

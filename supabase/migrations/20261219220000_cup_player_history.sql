begin;
-- Player history for the cups and European competitions (Mike, Dec 19): the FA Cup, Coppa Italia,
-- Champions League and Europa League. Their summaries are read and verified exactly like the
-- domestic leagues' (same parser, same checks against the stored result).
--
-- A club plays only a handful of cup games a year, so a cup fixture's history is each club's last
-- 30 matches across every competition we store: the ten domestic leagues, these four cups and the
-- Premier League. Games decided after extra time or on penalties are left out everywhere (their
-- box scores include extra time; player props settle on 90 minutes). A match we know finished but
-- have no verified report for is returned without players, so the card stops at that gap rather
-- than skipping it.
alter table private.competition_appearances drop constraint competition_appearances_league_check;
alter table private.competition_appearances add constraint competition_appearances_league_check
 check (league in ('esp.1','fra.1','ita.1','ger.1','por.1','ned.1','tur.1','ksa.1','sco.1','bra.1',
  'uefa.champions','uefa.europa','eng.fa','ita.coppa_italia'));

-- Maintenance: up to `per_league` summaries still to read in each competition (service role only).
create or replace function public.competition_form_missing(per_league int default 25) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('league',league,'event',event) order by league,kickoff desc),'[]') from (
  select l league,f.event,f.kickoff,row_number() over (partition by l order by f.kickoff desc,f.event) r
  from unnest(array['esp.1','fra.1','ita.1','ger.1','por.1','ned.1','tur.1','ksa.1','sco.1','bra.1',
   'uefa.champions','uefa.europa','eng.fa','ita.coppa_italia']) l
  cross join lateral private.competition_finals(l) f
  left join private.competition_appearances a on a.league=l and a.event=f.event
  where a.event is null or (a.players is null and a.attempts<3 and a.checked_at<now()-interval '12 hours')
 ) t where r<=least(greatest(per_league,1),40)
$$;

-- Members only. A league fixture: both clubs' last 30 games in that league. A cup fixture: both
-- clubs' last 30 games in any stored competition. Players null = no verified report yet.
create or replace function private.competition_player_form(l text,home text,away text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 domestic constant text[] := array['esp.1','fra.1','ita.1','ger.1','por.1','ned.1','tur.1','ksa.1','sco.1','bra.1'];
 cups constant text[] := array['uefa.champions','uefa.europa','eng.fa','ita.coppa_italia'];
begin
 if auth.uid() is null or private.has_membership() is not true or private.age_member_allowed() is not true then
   raise insufficient_privilege;
 end if;
 if not (l = any(domestic) or l = any(cups))
   or home !~ '^\d{1,10}$' or away !~ '^\d{1,10}$' or home=away then
   raise invalid_parameter_value;
 end if;
 if l = any(domestic) then
  return (
   with finals as materialized (select * from private.competition_finals(l))
   select coalesce(jsonb_agg(jsonb_build_object('club',c.club,'event',m.event,'date',m.kickoff,
     'competition',l,
     'opponent',case when m.home->>'provider_id'=c.club then m.away->>'name' else m.home->>'name' end,
     'players',(select jsonb_agg(p) from jsonb_array_elements(a.players) p where p->>'club'=c.club)
   ) order by m.kickoff desc,m.event),'[]')
   from unnest(array[home,away]) c(club)
   cross join lateral (select * from finals f where c.club in (f.home->>'provider_id',f.away->>'provider_id')
    order by f.kickoff desc,f.event limit 30) m
   left join private.competition_appearances a on a.league=l and a.event=m.event
  );
 end if;
 return (
  with clubs as (select club from unnest(array[home,away]) c(club)),
  -- Every stored final of either club outside the Premier League, with its verified report.
  stored as (
   select c.club,lg competition,f.event,f.kickoff,
    case when f.home->>'provider_id'=c.club then f.away->>'name' else f.home->>'name' end opponent,
    a.players
   from unnest(domestic||cups) lg
   cross join lateral private.competition_finals(lg) f
   join clubs c on c.club in (f.home->>'provider_id',f.away->>'provider_id')
   left join private.competition_appearances a on a.league=lg and a.event=f.event
  ),
  -- The Premier League history is kept by club name, so each club's ESPN id is turned into its
  -- name without relying on an earlier game in this cup (a club's first tie has none stored):
  -- the stored Premier League games, which carry id and name together; otherwise the name that
  -- recurs in the Premier League matches whose reports list this club's players (at least twice,
  -- and more often than any other name). No name, no Premier League rows.
  epl_ids as (
   select x.club,x.name,g.start_time
   from public.sports_games g
   cross join lateral (values (g.payload#>>'{home,provider_id}',g.payload#>>'{home,name}'),
    (g.payload#>>'{away,provider_id}',g.payload#>>'{away,name}')) x(club,name)
   join clubs c on c.club=x.club
   where g.sport='soccer' and coalesce(x.name,'')<>''
  ),
  recurring as (
   select c.club,v.name,count(*) k
   from clubs c
   join private.epl_appearances a on exists (select 1 from jsonb_array_elements(a.players) p where p->>'club'=c.club)
   join private.soccer_model_matches m on m.espn_id=a.event and m.kickoff>now()-interval '365 days'
   cross join lateral (values (m.home),(m.away)) v(name)
   group by 1,2
  ),
  names as (
   select distinct on (club) club,name from (
    select 1 rank,club,name,start_time from epl_ids
    union all
    select 2,r.club,r.name,null from recurring r
    where r.k>=2 and r.k>coalesce((select max(o.k) from recurring o where o.club=r.club and o.name<>r.name),0)
   ) n order by club,rank,start_time desc nulls last
  ),
  premier as (
   select n.club,'eng.1' competition,m.espn_id event,m.kickoff,
    case when m.home=n.name then m.away else m.home end opponent,a.players
   from names n
   join private.soccer_model_matches m on n.name in (m.home,m.away)
    and m.kickoff between now()-interval '365 days' and now()-interval '90 minutes'
   left join private.epl_appearances a on a.event=m.espn_id
   union all
   -- A Premier League final the history has not caught up with yet: a gap, never skipped.
   select c.club,'eng.1',g.provider_id,g.start_time,
    case when g.payload#>>'{home,provider_id}'=c.club then g.payload#>>'{away,name}' else g.payload#>>'{home,name}' end,
    null
   from clubs c join public.sports_games g on g.sport='soccer'
    and c.club in (g.payload#>>'{home,provider_id}',g.payload#>>'{away,provider_id}')
    and g.payload->>'completed'='true' and g.payload->>'status'='STATUS_FULL_TIME'
    and g.start_time between now()-interval '365 days' and now()-interval '90 minutes'
   where not exists (select 1 from private.soccer_model_matches z where z.espn_id=g.provider_id)
  ),
  allgames as (select * from stored union all select * from premier),
  recent as (
   select *,row_number() over (partition by club order by kickoff desc,event) r from allgames
  )
  select coalesce(jsonb_agg(jsonb_build_object('club',m.club,'event',m.event,'date',m.kickoff,
    'competition',m.competition,'opponent',m.opponent,
    'players',(select jsonb_agg(p) from jsonb_array_elements(m.players) p where p->>'club'=m.club)
  ) order by m.kickoff desc,m.event),'[]')
  from recent m where m.r<=30
 );
end $$;
revoke all on function private.competition_player_form(text,text,text) from public,anon,authenticated,service_role;
grant execute on function private.competition_player_form(text,text,text) to authenticated;
commit;

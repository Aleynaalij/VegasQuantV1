-- Synthetic disposable fixture, current catalog shape snapshot (no actual data).
set timezone='UTC';
create role anon; create role authenticated; create role service_role; create role fixture_admin; create schema private;
create table private.nfl_selection_gate_decisions(id uuid default gen_random_uuid(),created_at timestamp with time zone default now(),version text,entity text,entity_id uuid,accepted boolean,errors jsonb,evidence jsonb);
create table private.nfl_selection_identities(identity text,entity text,entity_id uuid,created_at timestamp with time zone default now(),primary key(identity));
create table private.nfl_selection_model_approvals(model_id text,markets text[],validation_url text,approved_at timestamp with time zone default now(),phases text[],positions text[],line_min numeric,line_max numeric,odds_min numeric,odds_max numeric,primary key(model_id));
create table private.nfl_selection_rule_versions(version text,effective_at timestamp with time zone default now(),rules jsonb,source text,primary key(version));
create table private.publish_receipts(request_id uuid,action text,response jsonb,created_at timestamp with time zone default now(),primary key(request_id));
create table private.push_deliveries(id uuid default gen_random_uuid(),subscription_id uuid,pick_id uuid,created_at timestamp with time zone default now(),next_at timestamp with time zone default now(),attempts integer default 0,sent_at timestamp with time zone,failed boolean default false,kind text default 'official'::text,event_key text,unique(subscription_id,pick_id));
create table private.research_identities(identity text,release_id uuid,created_at timestamp with time zone default now(),primary key(identity));
create table public.analysis_versions(id uuid default gen_random_uuid(),game_id uuid,version integer,title text,sections jsonb default '{}'::jsonb,projections jsonb default '{}'::jsonb,raw_handoff text,source text default 'Vegas Quant Ultra / owner handoff'::text,created_at timestamp with time zone default now(),intelligence jsonb,primary key(id));
create table public.audit_events(id uuid default gen_random_uuid(),entity text,entity_id uuid,action text,detail jsonb,created_at timestamp with time zone default now());
create table public.bankroll_transactions(id uuid default gen_random_uuid(),challenge_id uuid,pick_id uuid,kind text,amount_cents integer,balance_cents integer,created_at timestamp with time zone default now());
create table public.candidate_releases(id uuid default gen_random_uuid(),stage_id uuid,title text,candidates jsonb,expires_at timestamp with time zone,created_at timestamp with time zone default now(),publication_key text,primary key(id),unique(publication_key));
create table public.challenge_stages(id uuid default gen_random_uuid(),challenge_id uuid,stage_number integer,slot text,game_id uuid,status text default 'PREP'::text,pass_reason text,primary key(id));
create table public.challenges(id uuid default gen_random_uuid(),number integer,name text default 'The 5-Spot Challenge'::text,starting_cents integer default 2000,target_cents integer default 64000,balance_cents integer default 2000,status text default 'PREP'::text,current_stage integer default 1,pause_reason text,created_at timestamp with time zone default now());
create table public.games(id uuid default gen_random_uuid(),slug text,away_team text,home_team text,kickoff timestamp with time zone,venue text,slot text,created_at timestamp with time zone default now(),season integer,week integer,away_abbreviation text,home_abbreviation text,surface text,roof text,division_game boolean,rest_differential text,travel text,provider_id text,schedule_source text,schedule_observed_at timestamp with time zone,kickoff_tbd boolean default false,sport text default 'nfl'::text,primary key(id));
create table public.market_snapshots(id uuid default gen_random_uuid(),game_id uuid,observed_at timestamp with time zone,created_at timestamp with time zone default now(),source text,spread text,moneyline text,total text,kind text,notes text);
create table public.official_picks(id uuid default gen_random_uuid(),game_id uuid,stage_id uuid,analysis_id uuid,market text,selection text,recommended_line numeric,direction text,odds numeric,stake_cents integer,model_probability numeric,market_probability numeric,edge numeric,confidence numeric,risk numeric,predicted_close text,best_number text,bet_grade text,fear_index numeric,timing text,why_like text,why_lose text,playable_number text,pass_number text,book text,raw_handoff text,known_at_publication jsonb,created_at timestamp with time zone default now(),market_info_url text,gambly_url text,rule_ids text[] default '{}'::text[],primary key(id),unique(stage_id));
create table public.pick_entries(id uuid default gen_random_uuid(),pick_id uuid,line numeric,odds numeric,source text,bet_at timestamp with time zone,created_at timestamp with time zone default now());
create table public.source_observations(id uuid default gen_random_uuid(),game_id uuid,provider text,kind text,source text,observed_at timestamp with time zone,recorded_at timestamp with time zone default now(),fingerprint text,payload jsonb,primary key(id));
create table public.target_legs(id uuid default gen_random_uuid(),game_id uuid,analysis_version_id uuid,market_type text,player_name text,selection text,current_number text,current_odds numeric,target_number text,playable_number text,pass_number text,model_probability numeric,market_probability numeric,edge numeric,estimated_ev text,confidence numeric,risk numeric,predicted_close text,status text,why_we_like_it text,what_we_are_waiting_for text,why_it_could_lose text,rank integer,official_pick_id uuid,promoted_to_official boolean default false,created_at timestamp with time zone default now(),updated_at timestamp with time zone default now());
create table public.edge_releases(official_pick_id uuid,items jsonb,created_at timestamp with time zone default now(),id uuid default gen_random_uuid(),primary key(official_pick_id), foreign key(official_pick_id) references public.official_picks(id));
create table public.push_subscriptions(id uuid primary key,user_id uuid);
create table public.leg_tails(user_id uuid,leg_key text);
create table public.saved_legs(user_id uuid,leg_key text);
create view public.published_legs as select null::uuid release_id,null::text leg_key where false;
-- Synthetic boundary only: actual user auth/preferences not under test; fixture_admin is isolated role.
create function private.is_admin() returns boolean language sql as $$select current_setting('role')='fixture_admin'$$;
create function private.wants_publication(uuid,uuid,text) returns boolean language sql as $$select true$$;
grant usage on schema private to fixture_admin;
insert into private.nfl_selection_rule_versions(version,effective_at,rules,source) values('2026-10-16.r1',now()-interval '1 day','{"history_min":5,"history_margin":0.05,"edge_min":0.03,"preferred_min":-249,"preferred_max":-150,"pod_min":-300,"pod_max":-150,"halftime_max":3,"parlay_min":3,"parlay_max":4,"lead_limit":10,"rush_remaining_fraction":0.30,"adverse_cents":15,"quote_seconds":900,"live_seconds":120,"lock_hours":2}','synthetic fixture rule version');
CREATE OR REPLACE FUNCTION private.immutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ begin raise exception 'Published records are immutable. Add a new version or an explicit correction event.'; end $function$
;

CREATE OR REPLACE FUNCTION private.is_research_release(c jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select jsonb_typeof(c)='array' and jsonb_array_length(c)>0 and not exists(
   select 1 from jsonb_array_elements(c) x
     where jsonb_typeof(x)<>'object' or x->>'research' is distinct from 'true'
        or x->>'analysis_kind' is distinct from 'RESEARCH_BOARD'
           or coalesce(x->>'parlay','false')<>'false' or coalesce(x->>'pick_of_day','false')<>'false'
              or coalesce(x->>'fun_play','false')<>'false' or x ? 'legs' or x ? 'parlay_group'
                 or x ? 'supersedes_release_id' or x ? 'selection_gate');
                 $function$
;

CREATE OR REPLACE FUNCTION private.is_weekly_sleeper(c jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select jsonb_typeof(c)='array' and c#>>'{0,analysis_kind}'='ENTERTAINMENT_SLEEPER_PARLAY'
 and c#>>'{0,worth_a_dollar}'='true' and c#>>'{0,parlay}'='true'
$function$
;

CREATE OR REPLACE FUNCTION private.nfl_gate_number(v jsonb)
 RETURNS numeric
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
begin
 if jsonb_typeof(v) <> 'number' or v is null or v::text !~ '^-?[0-9]+(\.[0-9]+)?$' then return null; end if;
 return v::text::numeric;
end $function$
;

CREATE OR REPLACE FUNCTION private.nfl_gate_time(v text)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
 if v is null or v !~ '(Z|[+-][0-9]{2}:[0-9]{2})$' then return null; end if;
 return v::timestamptz;
exception when others then return null;
end $function$
;

CREATE OR REPLACE FUNCTION private.nfl_gate_identity(game uuid, player text, market text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare stat text; dir text; amount numeric; cleaned text:=lower(coalesce(market,'')); name text:=lower(coalesce(player,''));
begin
 -- Legacy official names may contain the whole target instead of a separate player field.
 if cleaned in ('player prop','') then cleaned:=name; name:=regexp_replace(name,'[[:space:]]+(over[[:space:]]+|under[[:space:]]+)?[0-9].*$',''); end if;
 stat:=case when cleaned like '%rushing%' then 'rushing_yards' when cleaned like '%receiving%' then 'receiving_yards' when cleaned like '%passing%' then 'passing_yards' when cleaned like '%reception%' or cleaned like '%catch%' then 'receptions' end;
 amount:=substring(cleaned from '([0-9]+(?:\.[0-9]+)?)')::numeric;
 dir:=case when cleaned like '%under%' then 'under' else 'over' end;
 if stat is not null and amount is not null then
  if dir='under' then amount:=ceil(amount)-1;
  elsif cleaned like '%+%' then amount:=ceil(amount);
  else amount:=floor(amount)+1; end if;
  return game::text||':'||regexp_replace(name,'[^a-z0-9]','','g')||':'||stat||':'||dir||':'||trim_scale(amount)::text;
 end if;
 return game::text||':'||regexp_replace(name||' '||cleaned,'[^a-z0-9]','','g');
end $function$
;

CREATE OR REPLACE FUNCTION private.nfl_selection_errors(c jsonb, rules jsonb, as_of timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 e jsonb:='[]'; s jsonb:=c->'selection_gate'; g public.games; q public.source_observations; initial_q public.source_observations;
 odds numeric:=private.nfl_gate_number(c->'odds'); threshold numeric; be numeric; clear_rate numeric;
 sample jsonb; x jsonb; total integer:=0; hits integer:=0; ids text[]:='{}'; vals numeric[]:='{}'; median_value numeric;
 value numeric; t timestamptz; qt timestamptz; observed timestamptz; cutoff timestamptz;
 phase text; stat text; dir text; position text; point numeric; provider_market text; provider_direction text;
 first_odds numeric; p numeric; baseline jsonb; matching jsonb; m text; required text;
begin
 if jsonb_typeof(s) is distinct from 'object' then return jsonb_build_array('R1-R8: selection_gate evidence object required'); end if;
 if coalesce(s->>'version','') <> '2026-10-16.r1' then e:=e||'"R1-R8: unsupported evidence version"'::jsonb; end if;
 begin select * into g from public.games where id=(c->>'game_id')::uuid;
 exception when invalid_text_representation then null; end;
 if g.id is null or upper(g.sport)<>'NFL' or g.kickoff_tbd then return e||'"R8: exact NFL game and confirmed kickoff required"'::jsonb; end if;
 phase:=s->>'phase'; stat:=s->>'stat'; dir:=s->>'direction'; position:=s->>'position';
 threshold:=trim_scale(private.nfl_gate_number(s->'threshold'));
 if phase is null or phase not in ('pregame','halftime') then e:=e||'"R4: phase must be pregame or halftime"'::jsonb; end if;
 if stat is null or stat not in ('rushing_yards','receiving_yards','receptions','passing_yards') or dir is null or dir not in ('at_least','over','under') or threshold is null or threshold<0 then
  return e||'"R8: supported structured player stat, direction and threshold required"'::jsonb;
 end if;
 if dir='at_least' and trunc(threshold)<>threshold then e:=e||'"R8: at-least stat targets require whole numbers"'::jsonb; end if;
 if coalesce(trim(c->>'name'),'')='' or position is null or position not in ('QB','RB','WR','TE') or coalesce(s->>'team','') not in (g.home_abbreviation,g.away_abbreviation) then
  e:=e||'"R8: named player, position and team required"'::jsonb;
 end if;
 -- Require an exact rendering of the structured selection so evidence cannot describe another line.
 m:=case stat when 'rushing_yards' then 'rushing yards' when 'receiving_yards' then 'receiving yards' when 'passing_yards' then 'passing yards' else 'receptions' end;
 required:=case dir when 'at_least' then threshold::text||'+ '||m when 'over' then 'Over '||threshold::text||' '||m else 'Under '||threshold::text||' '||m end;
 if coalesce(c->>'market','') <> 'Full game · '||required or coalesce(c->>'copy_text','') <> (c->>'name')||' '||required then
  e:=e||'"R8: display market and Gambly copy must exactly match structured target"'::jsonb;
 end if;
 if odds is null or abs(odds)<100 or abs(odds)>100000 or trunc(odds)<>odds or coalesce(c->>'book','')<>all(array['FanDuel','DraftKings','BetMGM','Caesars','BetRivers','Fanatics']) then
  e:=e||'"R8: exact numeric American price at a collected sportsbook required"'::jsonb;
 else be:=case when odds<0 then abs(odds)/(abs(odds)+100) else 100/(odds+100) end; end if;
 -- Historical screening is never substituted for model probability.
 sample:=s->'history';
 if jsonb_typeof(sample) is distinct from 'array' then e:=e||'"R1: sourced last-5+ game history required"'::jsonb;
 else
  for x in select * from jsonb_array_elements(sample) loop
   value:=private.nfl_gate_number(x->'value'); t:=private.nfl_gate_time(x->>'played_at');
   if value is null or t is null or t>=g.kickoff or t>=as_of or coalesce(x->>'source_url','') !~ '^https://' or coalesce(x->>'game_id','')='' or (x->>'game_id')=any(ids) then
    e:=e||'"R1: historical games must be unique, sourced and before publication/kickoff"'::jsonb;
   else
    ids:=array_append(ids,x->>'game_id'); vals:=array_append(vals,value); total:=total+1;
    if (dir='at_least' and value>=threshold) or (dir='over' and value>threshold) or (dir='under' and value<threshold) then hits:=hits+1; end if;
   end if;
  end loop;
  if total<(rules->>'history_min')::integer or s->>'history_window' is distinct from 'latest_consecutive_games' or coalesce(s->>'history_source_url','') !~ '^https://' then e:=e||'"R1: at least five latest consecutive games and history provenance required"'::jsonb; end if;
  if total>0 then
   clear_rate:=hits::numeric/total;
   select percentile_cont(0.5) within group(order by z) into median_value from unnest(vals) z;
   if be is null or clear_rate < be+(rules->>'history_margin')::numeric then e:=e||'"R1: last-5+ clear rate below break-even plus five points"'::jsonb; end if;
  end if;
 end if;
 -- Model registry must contain independently approved validation, not SHADOW_ONLY.
 p:=private.nfl_gate_number(s->'model_probability'); cutoff:=private.nfl_gate_time(s->>'historical_cutoff');
 if not exists(select 1 from private.nfl_selection_model_approvals a where a.model_id=s->>'model_id' and stat=any(a.markets) and phase=any(a.phases) and position=any(a.positions) and threshold between a.line_min and a.line_max and odds between a.odds_min and a.odds_max and a.approved_at<=as_of)
  or p is null or p<0 or p>1 or cutoff is null or cutoff>=g.kickoff or cutoff>as_of
  or coalesce(s->>'forecast_source_url','') !~ '^https://' or jsonb_typeof(s->'input_hashes') is distinct from 'object' or s->'input_hashes'='{}'::jsonb
  or private.nfl_gate_time(s->>'generated_at') is null or private.nfl_gate_time(s->>'generated_at')>as_of
  or private.nfl_gate_time(s->>'generated_at')<as_of-interval '15 minutes'
 then e:=e||'"BIBLE/R2: approved priced model evidence required; SHADOW_ONLY and historical clear rates cannot establish edge"'::jsonb;
 elsif be is null or p-be<(rules->>'edge_min')::numeric then e:=e||'"BIBLE/R2: model edge below three percentage points"'::jsonb; end if;
 if (dir='under' or median_value is null or threshold>=median_value) and odds between (rules->>'preferred_min')::numeric and (rules->>'preferred_max')::numeric then
  e:=e||'"R2: preferred alternate over target must be below historical median"'::jsonb;
 end if;
 if c->>'pick_of_day'='true' and (odds is null or odds not between (rules->>'pod_min')::numeric and (rules->>'pod_max')::numeric) then e:=e||'"R3: Pick of the Day must be -150 through -300"'::jsonb; end if;
 if odds<=-500 and coalesce(c->>'parlay_group','')='' then e:=e||'"R3: -500 or shorter is an anchor only, never a standalone selection"'::jsonb; end if;
 if position='TE' and stat<>'receptions' then e:=e||'"R5: tight ends require receptions or skip"'::jsonb; end if;
 if phase='pregame' and (as_of>=g.kickoff or as_of<g.kickoff-make_interval(hours=>(rules->>'lock_hours')::integer)) then e:=e||'"R7: publish only after a fresh lock review within two hours before kickoff; earlier cards remain drafts"'::jsonb; end if;
 if phase='halftime' then
  if as_of<g.kickoff or odds is null or odds not between (rules->>'preferred_min')::numeric and (rules->>'preferred_max')::numeric or dir='under' then e:=e||'"R4: halftime requires overs at -150 through -249 after kickoff"'::jsonb; end if;
  if coalesce(s->>'live_status','')<>'STATUS_HALFTIME' or private.nfl_gate_time(s->>'live_observed_at') is null or private.nfl_gate_time(s->>'live_observed_at')<as_of-make_interval(secs=>(rules->>'live_seconds')::integer) or private.nfl_gate_time(s->>'live_observed_at')>as_of or coalesce(s->>'live_source_url','') !~ '^https://' then e:=e||'"R4: fresh sourced halftime status required"'::jsonb; end if;
  value:=private.nfl_gate_number(s->'team_lead');
  if value is null or (stat in ('receiving_yards','receptions') and value >= (rules->>'lead_limit')::numeric) then e:=e||'"R4: no receiving overs for teams leading by ten or more; score evidence required"'::jsonb; end if;
  value:=private.nfl_gate_number(s->'first_half_yards');
  if stat='rushing_yards' and (value is null or value<=0 or greatest(threshold-value,0)>value*(rules->>'rush_remaining_fraction')::numeric) then e:=e||'"R4: rushing target needs over thirty percent of first-half yards, or first-half evidence is missing"'::jsonb; end if;
 end if;
 foreach required in array array['opportunity_case','failure_path','role_source_url','availability_source_url','game_script_review'] loop
  if coalesce(trim(s->>required),'')='' then e:=e||jsonb_build_array('REVIEW: missing '||required); end if;
 end loop;
 if s->>'availability_verified' is distinct from 'true' then e:=e||'"REVIEW: explicit availability verification required"'::jsonb; end if;
 -- Link to immutable collector observation and match exact player/line/direction/price.
 begin select * into q from public.source_observations where id=(s->>'quote_observation_id')::uuid; exception when invalid_text_representation then null; end;
 provider_market:=case stat when 'rushing_yards' then 'player_rush_yds' when 'receiving_yards' then 'player_reception_yds' when 'passing_yards' then 'player_pass_yds' else 'player_receptions' end;
 provider_direction:=case dir when 'under' then 'Under' else 'Over' end;
 point:=case dir when 'at_least' then threshold-0.5 else threshold end;
 qt:=private.nfl_gate_time(q.payload->>'provider_updated_at'); observed:=private.nfl_gate_time(c->>'quote_observed_at');
 if q.id is null or q.game_id is distinct from g.id or q.kind<>'odds' or q.payload->>'book' is distinct from c->>'book'
  or q.payload->>'market' not in (provider_market,provider_market||'_alternate') or qt is null or qt>as_of or qt<as_of-make_interval(secs=>case when phase='halftime' then (rules->>'live_seconds')::integer else (rules->>'quote_seconds')::integer end)
  or observed is distinct from qt or q.recorded_at>as_of or coalesce(c->>'quote_source_url','')!~'^https://' or c->>'quote_source_url' is distinct from q.source then
  e:=e||'"R8: fresh immutable exact-market observation from the published sportsbook and quote provenance required"'::jsonb;
 else
  select o into matching from jsonb_array_elements(q.payload->'outcomes') o where o->>'description'=c->>'name' and o->>'name'=provider_direction and private.nfl_gate_number(o->'point')=point and private.nfl_gate_number(o->'price')=odds limit 1;
  if matching is null then e:=e||'"R8: quote does not match exact player, market, direction, line and price"'::jsonb; end if;
  if exists(select 1 from public.source_observations newer where newer.game_id=g.id and newer.kind='odds' and newer.payload->>'book'=q.payload->>'book' and newer.payload->>'market'=q.payload->>'market' and newer.observed_at>q.observed_at and newer.recorded_at<=as_of) then e:=e||'"R7: a newer market snapshot exists; refresh the selection"'::jsonb; end if;
 end if;
 begin select * into initial_q from public.source_observations where id=(s->>'initial_quote_observation_id')::uuid; exception when invalid_text_representation then null; end;
 if initial_q.id is null or initial_q.game_id is distinct from g.id or initial_q.payload->>'book' is distinct from q.payload->>'book' or initial_q.payload->>'market' is distinct from q.payload->>'market' or initial_q.observed_at>q.observed_at then e:=e||'"R7: matching initial price observation required"'::jsonb;
 else
  select o into baseline from jsonb_array_elements(initial_q.payload->'outcomes') o where o->>'description'=c->>'name' and o->>'name'=provider_direction and private.nfl_gate_number(o->'point')=point limit 1;
  if exists(select 1 from public.source_observations earlier cross join lateral jsonb_array_elements(earlier.payload->'outcomes') o
   where earlier.game_id=g.id and earlier.kind='odds' and earlier.payload->>'book'=q.payload->>'book' and earlier.payload->>'market'=q.payload->>'market'
   and earlier.observed_at<initial_q.observed_at and o->>'description'=c->>'name' and o->>'name'=provider_direction and private.nfl_gate_number(o->'point')=point) then
   e:=e||'"R7: initial observation must be earliest stored exact selection price"'::jsonb;
  end if;
  first_odds:=private.nfl_gate_number(baseline->'price');
  if first_odds is null or (odds-first_odds >= (rules->>'adverse_cents')::numeric) then e:=e||'"R7: initial price missing or market moved fifteen cents or more against selection"'::jsonb; end if;
 end if;
 return e;
end $function$
;

CREATE OR REPLACE FUNCTION private.audit_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ begin insert into public.audit_events(entity,entity_id,action,detail) values(tg_table_name,new.id,tg_op,jsonb_build_object('after',to_jsonb(new),'before',case when tg_op='UPDATE' then to_jsonb(old) else null end)); return new; end $function$
;

CREATE OR REPLACE FUNCTION private.capture_edge_release()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare g public.games; extras jsonb; top_pick jsonb;
begin
 if new.stage_id is null or new.edge<3 then return new; end if;
 select * into g from public.games where id=new.game_id;
 top_pick:=jsonb_build_object('selection',new.selection,'odds',new.odds,'edge',new.edge,'model_probability',new.model_probability,'market_probability',new.market_probability,'confidence',new.confidence,'why_like',new.why_like,'why_lose',new.why_lose,'playable_number',new.playable_number,'pass_number',new.pass_number,'game_id',g.id,'slug',g.slug,'matchup',g.away_team||' @ '||g.home_team,'kickoff',g.kickoff,'source_at',new.created_at,'role','Challenge pick');
 select coalesce(jsonb_agg(x.item order by x.rank nulls last,x.edge desc,x.id),'[]'::jsonb) into extras from (
  select distinct on (t.game_id,t.selection) t.id,t.rank,t.edge,
   jsonb_build_object('selection',t.selection,'number',t.current_number,'odds',t.current_odds,'edge',t.edge,'model_probability',t.model_probability,'market_probability',t.market_probability,'confidence',t.confidence,'why_like',t.why_we_like_it,'why_lose',t.why_it_could_lose,'playable_number',t.playable_number,'pass_number',t.pass_number,'game_id',tg.id,'slug',tg.slug,'matchup',tg.away_team||' @ '||tg.home_team,'kickoff',tg.kickoff,'source_at',t.created_at,'target_id',t.id,'role','Additional edge') item
  from public.target_legs t join public.games tg on tg.id=t.game_id
  where t.status='BETTABLE' and t.edge>=3 and t.current_odds is not null and t.current_number is not null
   and t.model_probability is not null and t.market_probability is not null and t.confidence is not null
   and t.created_at<=new.created_at and tg.kickoff>new.created_at and tg.slot=g.slot
   and (tg.kickoff at time zone 'America/New_York')::date=(g.kickoff at time zone 'America/New_York')::date
   and not(t.game_id=new.game_id and lower(trim(t.selection))=lower(trim(new.selection)))
   and t.analysis_version_id=(select a.id from public.analysis_versions a where a.game_id=t.game_id and a.created_at<=new.created_at order by a.version desc limit 1)
  order by t.game_id,t.selection,t.created_at desc
 ) x;
 select coalesce(jsonb_agg(value),'[]'::jsonb) into extras from (select value from jsonb_array_elements(extras) limit 2) limited;
 insert into public.edge_releases(official_pick_id,items,created_at) values(new.id,jsonb_build_array(top_pick)||extras,new.created_at);
 return new;
end $function$
;

CREATE OR REPLACE FUNCTION private.cite_bible_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  game_sport text;
begin
  if cardinality(new.rule_ids) = 0 then
    select coalesce(array_agg(q.id order by q.first_at), '{}') into new.rule_ids
    from (
      select m[1] as id, min(x.ord) as first_at
      from regexp_matches(coalesce(new.why_like, '') || ' ' || coalesce(new.why_lose, ''),
                          '\m(R-(?:0[1-9]|[1-3][0-9]|40))\M', 'g') with ordinality as x(m, ord)
      group by m[1]
    ) q;
  end if;
  select g.sport into game_sport from public.games g where g.id = new.game_id;
  if game_sport = 'nba' and cardinality(new.rule_ids) = 0 then
    raise exception 'NBA picks must cite at least one NBA Betting Bible rule (R-01 to R-40) in the case or the risks';
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION private.enqueue_pick_push()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ begin
 insert into private.push_deliveries(subscription_id,pick_id) select id,new.id from public.push_subscriptions where private.wants_publication(user_id,new.game_id,new.selection||' '||new.why_like) on conflict do nothing;return new;end $function$
;

CREATE OR REPLACE FUNCTION private.enqueue_price_push()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare old_ids uuid[]; original_keys text[];
begin
  select coalesce(array_agg(distinct (c ->> 'supersedes_release_id')::uuid), '{}')
    into old_ids
    from jsonb_array_elements(new.candidates) c
   where c ->> 'supersedes_release_id' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  if cardinality(old_ids) = 0 or new.expires_at <= now() then return new; end if;
  select coalesce(array_agg(distinct c ->> 'original_leg_key'), '{}')
    into original_keys
    from jsonb_array_elements(new.candidates) c
   where coalesce(c ->> 'original_leg_key', '') <> '';
  insert into private.push_deliveries(subscription_id, kind, event_key, next_at)
  select s.id, 'price', 'price:' || new.id::text, now() + interval '1 minute'
    from public.push_subscriptions s
   where s.user_id in (
           select t.user_id from public.leg_tails t
            where t.leg_key = any(original_keys)
               or t.leg_key in (select l.leg_key from public.published_legs l where l.release_id = any(old_ids))
           union
           select v.user_id from public.saved_legs v
            where v.leg_key = any(original_keys)
               or v.leg_key in (select l.leg_key from public.published_legs l where l.release_id = any(old_ids)))
  on conflict do nothing;
  return new;
exception when others then
  raise warning 'Price alert could not be queued';
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION private.guard_nfl_edge_release()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.official_picks; item jsonb;
begin
 select * into p from public.official_picks where id=new.official_pick_id;
 if not exists(select 1 from public.games g where g.id=p.game_id and upper(g.sport)='NFL') then return new; end if;
 item:=new.items->0;
 if jsonb_array_length(new.items)<>1 or item->>'selection' is distinct from p.selection
  or private.nfl_gate_number(item->'odds') is distinct from p.odds
  or not exists(select 1 from private.nfl_selection_gate_decisions d where d.entity='official_picks' and d.entity_id=p.id and d.accepted) then
  raise exception using errcode='23514',message='NFL_SELECTION_GATE_BLOCKED',detail='Edge releases require the gated official selection only; unreviewed target-leg extras are prohibited';
 end if;
 return new;
end $function$
;

CREATE OR REPLACE FUNCTION private.enforce_research_board()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
                  declare
                   c jsonb; idx integer:=0; errors jsonb:='[]'; g public.games; odds numeric; threshold numeric; base text;
                    quoted timestamptz; ev jsonb; cleared numeric; sample numeric; be numeric; sel text; keys text[]:='{}';
                     m text[]; rule_version text;
                     begin
                      for c in select * from jsonb_array_elements(new.candidates) loop
                        idx:=idx+1;
                          g:=null;
                            if coalesce(c->>'game_id','') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
                               select * into g from public.games where id=(c->>'game_id')::uuid;
                                 end if;
                                   if g.id is null or upper(g.sport)<>'NFL' or g.kickoff_tbd or g.kickoff<=now() then
                                      errors:=errors||jsonb_build_array(idx||': upcoming NFL game required'); continue;
                                        end if;
                                          if new.expires_at>g.kickoff then errors:=errors||jsonb_build_array(idx||': board must expire by kickoff'); end if;
                                            m:=regexp_match(coalesce(c->>'market',''),'^Full game · ([0-9]{1,3})\+ (rushing yards|receiving yards|passing yards|receptions)$');
                                              if m is null or coalesce(trim(c->>'name'),'')='' then errors:=errors||jsonb_build_array(idx||': full-game N+ player stat required'); continue; end if;
                                                threshold:=m[1]::numeric;
                                                  base:=case m[2] when 'rushing yards' then 'player_rush_yds' when 'receiving yards' then 'player_reception_yds'
                                                     when 'passing yards' then 'player_pass_yds' else 'player_receptions' end;
                                                       odds:=private.nfl_gate_number(c->'odds');
                                                         if c->>'book' is distinct from 'FanDuel' or odds is null or odds>-150 or odds<=-300 then
                                                            errors:=errors||jsonb_build_array(idx||': FanDuel price from -150 to -299 required'); continue;
                                                              end if;
                                                                quoted:=private.nfl_gate_time(c->>'quote_observed_at');
                                                                  if quoted is null or quoted<now()-interval '8 hours' or not exists(
                                                                     select 1 from public.source_observations o cross join lateral jsonb_array_elements(o.payload->'outcomes') x
                                                                        where o.game_id=g.id and o.kind='odds' and o.payload->>'book'='FanDuel'
                                                                            and o.payload->>'market' in (base, base||'_alternate') and o.observed_at=quoted
                                                                                and x->>'name'='Over' and x->>'description'=c->>'name'
                                                                                    and private.nfl_gate_number(x->'point')=threshold-0.5 and private.nfl_gate_number(x->'price')=odds) then
                                                                                       errors:=errors||jsonb_build_array(idx||': exact recent FanDuel observation required'); continue;
                                                                                         end if;
                                                                                           ev:=c->'research_evidence';
                                                                                             cleared:=private.nfl_gate_number(ev->'cleared'); sample:=private.nfl_gate_number(ev->'sample');
                                                                                               be:=-odds/(-odds+100)*100;
                                                                                                 if cleared is null or sample is null or sample<5 or cleared<0 or cleared>sample or cleared/sample*100<be+5 then
                                                                                                    errors:=errors||jsonb_build_array(idx||': recent form must beat break-even by five points'); continue;
                                                                                                      end if;
                                                                                                        if coalesce(trim(c->>'why'),'')='' or coalesce(trim(c->>'risk'),'')='' or jsonb_typeof(c->'sources') is distinct from 'array' then
                                                                                                           errors:=errors||jsonb_build_array(idx||': why, risk and sources required'); continue;
                                                                                                             end if;
                                                                                                               sel:=private.nfl_gate_identity(g.id,c->>'name',c->>'market');
                                                                                                                 if sel=any(keys) or exists(select 1 from private.research_identities r where r.identity=sel)
                                                                                                                    or exists(select 1 from private.nfl_selection_identities i where i.identity=sel) then
                                                                                                                       errors:=errors||jsonb_build_array(idx||': selection already published');
                                                                                                                         end if;
                                                                                                                           keys:=array_append(keys,sel);
                                                                                                                            end loop;
                                                                                                                             if jsonb_array_length(errors)>0 then
                                                                                                                               raise exception using errcode='23514', message='RESEARCH_BOARD_BLOCKED', detail=errors::text;
                                                                                                                                end if;
                                                                                                                                 foreach sel in array keys loop
                                                                                                                                   insert into private.research_identities(identity,release_id) values(sel,new.id);
                                                                                                                                    end loop;
                                                                                                                                     select r.version into rule_version from private.nfl_selection_rule_versions r where r.effective_at<=now() order by r.effective_at desc, r.version desc limit 1;
                                                                                                                                      insert into private.nfl_selection_gate_decisions(version,entity,entity_id,accepted,errors,evidence)
                                                                                                                                        values(rule_version,'research_board',new.id,true,'[]',new.candidates);
                                                                                                                                         return new;
                                                                                                                                         end $function$
;

CREATE OR REPLACE FUNCTION private.enforce_nfl_selection_gate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
<<gate>>
declare
 rules record; c jsonb; leaf jsonb; evidence jsonb; errors jsonb:='[]'; errs jsonb; all_candidates jsonb;
 game uuid; sport text; idx integer:=0; cnt integer:=0; halftime_cnt integer:=0; pod_cnt integer:=0; keys text[]:='{}'; identity text;
 bundle jsonb; bundle_count integer:=0; key text; chosen jsonb; selections jsonb:='[]';
begin
 select * into rules from private.nfl_selection_rule_versions where effective_at<=now() order by effective_at desc,version desc limit 1;
 if tg_table_name='official_picks' then
  select upper(g.sport) into sport from public.games g where g.id=new.game_id;
  if sport<>'NFL' then return new; end if;
  select a.sections->'selection_gate' into evidence from public.analysis_versions a where a.id=new.analysis_id;
  c:=jsonb_build_object('game_id',new.game_id,'name',evidence->>'player_name','market',evidence->>'market','copy_text',evidence->>'copy_text','odds',new.odds,'book',new.book,'quote_observed_at',evidence->>'quote_observed_at','quote_source_url',evidence->>'quote_source_url','selection_gate',evidence);
  if new.selection is distinct from evidence->>'copy_text' or new.market<>'Player Prop'
   or new.recommended_line is distinct from private.nfl_gate_number(evidence->'threshold')
   or new.direction is distinct from (case when evidence->>'direction'='under' then 'under' else 'over' end)
   or new.model_probability is distinct from private.nfl_gate_number(evidence->'model_probability')*100 then
   raise exception using errcode='23514',message='NFL_SELECTION_GATE_BLOCKED',detail='Official selection, line, direction and probability must match reviewed analysis selection_gate';
  end if;
  all_candidates:=jsonb_build_array(c);
 else
  all_candidates:=new.candidates;
 end if;
 for c in select * from jsonb_array_elements(all_candidates) loop
  idx:=idx+1;
  if c->>'parlay'='true' then bundle:=c; bundle_count:=bundle_count+1; continue; end if;
  begin game:=(c->>'game_id')::uuid; exception when invalid_text_representation then game:=null; end;
  if game is null and tg_table_name='candidate_releases' then select s.game_id into game from public.challenge_stages s where s.id=new.stage_id; c:=c||jsonb_build_object('game_id',game); end if;
  select upper(g.sport) into sport from public.games g where g.id=game;
  if sport is null then errors:=errors||jsonb_build_array('R8: candidate '||idx||' has no resolvable game'); continue; end if;
  if sport<>'NFL' then continue; end if;
  cnt:=cnt+1;
  if c#>>'{selection_gate,phase}'='halftime' then halftime_cnt:=halftime_cnt+1; end if;
  if c->>'pick_of_day'='true' then pod_cnt:=pod_cnt+1; end if;
  errs:=private.nfl_selection_errors(c,rules.rules,now());
  if jsonb_array_length(errs)>0 then errors:=errors||jsonb_build_object('candidate',idx,'errors',errs); end if;
  identity:=private.nfl_gate_identity(game,c->>'name',c->>'market');
  if identity=any(keys) or exists(select 1 from private.nfl_selection_identities i where i.identity=gate.identity) then errors:=errors||jsonb_build_array('R8: duplicate selection at candidate '||idx); end if;
  keys:=array_append(keys,identity); selections:=selections||jsonb_build_array(c);
 end loop;
 if cnt=0 and bundle_count>0 then raise exception using message='NFL_SELECTION_GATE_BLOCKED',detail='Bundles require structured leaf selections; no bundle-only bypass'; end if;
 if halftime_cnt>(rules.rules->>'halftime_max')::integer or (halftime_cnt>0 and halftime_cnt<>cnt) then errors:=errors||'"R4: at most three halftime legs and no mixed pregame/halftime card"'::jsonb; end if;
 if pod_cnt>1 then errors:=errors||'"R3: only one Pick of the Day per release"'::jsonb; end if;
 if cnt>0 and bundle_count>0 then
  if bundle_count<>1 or cnt<>jsonb_array_length(all_candidates)-bundle_count or cnt not between (rules.rules->>'parlay_min')::integer and least((rules.rules->>'parlay_max')::integer,case when halftime_cnt>0 then (rules.rules->>'halftime_max')::integer else 4 end)
   or jsonb_typeof(bundle->'leg_keys') is distinct from 'array' or jsonb_typeof(bundle->'parlay_legs') is distinct from 'array' then errors:=errors||'"R6: one parlay with three to four qualifying leaves (halftime maximum three) required"'::jsonb;
  elsif jsonb_array_length(bundle->'leg_keys')<>cnt or jsonb_array_length(bundle->'parlay_legs')<>cnt then errors:=errors||'"R6: bundle and leaf counts differ"'::jsonb;
  else
   idx:=0;
   for leaf in select * from jsonb_array_elements(all_candidates) loop
    idx:=idx+1; if leaf->>'parlay'='true' then continue; end if;
    key:='candidate:'||new.id::text||':'||idx;
    if not (bundle->'leg_keys' ? key) or leaf->>'parlay_group' is distinct from new.id::text then errors:=errors||'"R6: bundle must reference exact leaves in this release"'::jsonb; end if;
    select x into chosen from jsonb_array_elements(bundle->'parlay_legs') x where x->>'name'=leaf->>'name' and x->>'market'=leaf->>'market' limit 1;
    if chosen is null then errors:=errors||'"R6: displayed parlay legs differ from validated leaves"'::jsonb; end if;
   end loop;
  end if;
  if coalesce(trim(bundle->>'correlation_review'),'')='' or coalesce(trim(bundle->>'failure_scenarios'),'')='' then errors:=errors||'"R6: correlation review and shared failure scenarios required"'::jsonb; end if;
  if bundle->>'pick_of_day'='true' then errors:=errors||'"R3: Pick of the Day must be a single selection"'::jsonb; end if;
 elsif cnt>0 and exists(select 1 from jsonb_array_elements(selections) x where coalesce(x->>'parlay_group','')<>'') then errors:=errors||'"R6: anchor/group requires a validated bundle in the same release"'::jsonb;
 end if;
 if jsonb_array_length(errors)>0 then raise exception using errcode='23514', message='NFL_SELECTION_GATE_BLOCKED',detail=jsonb_build_object('version',rules.version,'errors',errors)::text,hint='Read research/lessons/README.md and docs/product/nfl-selection-gate.md; withhold failed legs.'; end if;
 if cnt>0 then
  -- Unique identities close concurrent publication races, even for privileged direct inserts.
  foreach identity in array keys loop
   insert into private.nfl_selection_identities(identity,entity,entity_id) values(identity,tg_table_name,new.id);
  end loop;
  insert into private.nfl_selection_gate_decisions(version,entity,entity_id,accepted,errors,evidence) values(rules.version,tg_table_name,new.id,true,'[]',all_candidates);
 end if;
 return new;
end $function$
;

CREATE OR REPLACE FUNCTION private.enforce_weekly_sleeper()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 bundle jsonb:=new.candidates->0; c jsonb; ev jsonb; x jsonb; q public.source_observations;
 g public.games; earliest timestamptz; latest timestamptz; cutoff timestamptz; generated timestamptz;
 ids uuid[]:='{}'; history_ids text[]; keys jsonb:='[]'; shown jsonb:='[]'; copies text[]:='{}';
 i integer:=0; sample integer; m text[]; source_url text; source_id text; required text; season integer; week integer;
begin
 if jsonb_array_length(new.candidates) not between 3 and 13 then raise exception 'SLEEPER_BLOCKED: two to twelve distinct-game leaves required';end if;
 if new.publication_key !~ '^worth-a-dollar-[0-9]{4}-week[0-9]{1,2}-v[0-9]+$' then raise exception 'SLEEPER_BLOCKED: weekly publication key required';end if;
 foreach required in array array['why','risk','correlation_review','failure_scenarios'] loop
  if length(btrim(coalesce(bundle->>required,'')))=0 then raise exception 'SLEEPER_BLOCKED: missing bundle %',required;end if;
 end loop;
 for c in select value from jsonb_array_elements(new.candidates) loop
  i:=i+1;
  if jsonb_typeof(c) is distinct from 'object' or c->>'pick_of_day' is distinct from 'false' or c->>'fun_play' is distinct from 'false'
   or coalesce(c->>'research','false')<>'false' then raise exception 'SLEEPER_BLOCKED: no POD, Hail Mary or research-board mixing';end if;
  foreach required in array array['odds','price','payout','combined_odds','combined_price','edge','ev','confidence','model_probability','model_id','selection_gate','book'] loop
   if c ? required and c->required<>'null'::jsonb then raise exception 'SLEEPER_BLOCKED: unpriced entertainment cannot claim %',required;end if;
  end loop;
  if coalesce(c->>'gambly_url','') not in ('https://gambly.com','https://gambly.com/') then raise exception 'SLEEPER_BLOCKED: supported Gambly link required';end if;
  if i=1 then continue;end if;
  if c->>'analysis_kind' is distinct from 'ENTERTAINMENT_SLEEPER' or coalesce(c->>'parlay','false')<>'false'
   or coalesce(c->>'worth_a_dollar','false')<>'false' or c->>'parlay_group' is distinct from new.id::text then raise exception 'SLEEPER_BLOCKED: exact sleeper leaves required';end if;
  select * into g from public.games where id=(c->>'game_id')::uuid;
  if g.id is null or lower(g.sport)<>'nfl' or g.season is null or g.week is null or g.kickoff_tbd or g.kickoff<=now() or g.kickoff>now()+interval '7 days' then raise exception 'SLEEPER_BLOCKED: confirmed upcoming NFL game required';end if;
  if g.id=any(ids) then raise exception 'SLEEPER_BLOCKED: one sleeper per distinct game';end if;ids:=array_append(ids,g.id);
  if season is not null and (g.season<>season or g.week<>week) then raise exception 'SLEEPER_BLOCKED: one season/week only';end if;
  season:=g.season;week:=g.week;earliest:=least(earliest,g.kickoff);latest:=greatest(latest,g.kickoff);
  m:=regexp_match(coalesce(c->>'market',''),'^Full game · ([0-9]{1,3})\+ (rushing yards|receiving yards|passing yards|receptions)$');
  if m is null or m[1]::integer<1 or length(btrim(coalesce(c->>'name','')))=0
   or c->>'copy_text' is distinct from (c->>'name')||' '||m[1]||'+ '||m[2] then raise exception 'SLEEPER_BLOCKED: exact player/stat-only copy and target required';end if;
  ev:=c->'sleeper_evidence';cutoff:=private.nfl_gate_time(c->>'historical_cutoff');generated:=private.nfl_gate_time(c->>'generated_at');
  if ev ?| array['model_probability','model_id','edge','ev','confidence','validated'] then raise exception 'SLEEPER_BLOCKED: no model claims in evidence';end if;
  if jsonb_typeof(ev) is distinct from 'object' or cutoff is null or generated is null or cutoff>generated or generated>now() or generated<now()-interval '1 hour'
   or coalesce(ev->>'position','') not in ('QB','RB','WR','TE') or (ev->>'position'='TE' and m[2]<>'receptions') then raise exception 'SLEEPER_BLOCKED: fresh cutoff/role and TE receptions required';end if;
  foreach required in array array['opportunity_case','failure_path','matchup_case','availability_status','availability_note'] loop
   if length(btrim(coalesce(ev->>required,'')))=0 then raise exception 'SLEEPER_BLOCKED: missing %',required;end if;
  end loop;
  if ev->>'availability_status' not in ('confirmed_available','questionable','unconfirmed') then raise exception 'SLEEPER_BLOCKED: unavailable player excluded';end if;
  if length(btrim(coalesce(c->>'why','')))=0 or length(btrim(coalesce(c->>'risk','')))=0 or length(btrim(coalesce(c->>'quote_context','')))=0 then raise exception 'SLEEPER_BLOCKED: visible case/risk/unknown market required';end if;
  -- Historical facts remain facts; no priced clear-rate or probability is inferred.
  if jsonb_typeof(ev->'history') is distinct from 'array' or jsonb_array_length(ev->'history')<5 or ev->>'history_window' is distinct from 'latest_consecutive_games' then raise exception 'SLEEPER_BLOCKED: latest five sourced games required';end if;
  history_ids:='{}';sample:=0;
  for x in select value from jsonb_array_elements(ev->'history') loop
   if coalesce(x->>'game_id','')='' or x->>'game_id'=any(history_ids) or private.nfl_gate_number(x->'value') is null
    or private.nfl_gate_time(x->>'played_at') is null or private.nfl_gate_time(x->>'played_at')>=cutoff
    or coalesce(x->>'source_url','') !~ '^https://[^[:space:]]+$' then raise exception 'SLEEPER_BLOCKED: unique historical facts before cutoff required';end if;
   history_ids:=array_append(history_ids,x->>'game_id');sample:=sample+1;
  end loop;
  if jsonb_typeof(c->'source_observation_ids') is distinct from 'array' or jsonb_array_length(c->'source_observation_ids')=0 then raise exception 'SLEEPER_BLOCKED: immutable source observations required';end if;
  foreach required in array array['history_source_url','role_source_url','availability_source_url','weather_source_url'] loop
   source_url:=ev->>required;
   if source_url is null and required='weather_source_url' and length(btrim(coalesce(ev->>'weather_unknown','')))>0 then continue;end if;
   if coalesce(source_url,'') !~ '^https://[^[:space:]]+$' then raise exception 'SLEEPER_BLOCKED: source or explicit weather unknown required';end if;
   if not exists(select 1 from jsonb_array_elements(c->'sources') s where s->>'url'=source_url) then raise exception 'SLEEPER_BLOCKED: displayed sources must match evidence';end if;
   if not exists(select 1 from public.source_observations o cross join lateral jsonb_array_elements(o.payload->'source_files') f
    where o.id::text in(select jsonb_array_elements_text(c->'source_observation_ids')) and o.game_id=g.id and o.recorded_at<=cutoff
    and f->>'url'=source_url and f->>'sha256' ~ '^[a-f0-9]{64}$' and private.nfl_gate_time(f->>'retrieved_at')<=cutoff
    and private.nfl_gate_time(f->>'retrieved_at')>=now()-interval '7 days') then raise exception 'SLEEPER_BLOCKED: hashed source provenance missing';end if;
  end loop;
  keys:=keys||jsonb_build_array('candidate:'||new.id::text||':'||i);
  shown:=shown||jsonb_build_array(jsonb_build_object('name',c->>'name','market',c->>'market'));
  copies:=array_append(copies,c->>'copy_text');
 end loop;
 if new.publication_key !~ ('^worth-a-dollar-'||season||'-week'||week||'-v[0-9]+$') then raise exception 'SLEEPER_BLOCKED: key must match slate';end if;
 if split_part(new.publication_key,'-v',2)::integer<1 or (split_part(new.publication_key,'-v',2)='1' and bundle->>'supersedes_release_id' is not null) then raise exception 'SLEEPER_BLOCKED: original and revision identity invalid';end if;
 if split_part(new.publication_key,'-v',2)<>'1' and coalesce(bundle->>'supersedes_release_id','')='' then raise exception 'SLEEPER_BLOCKED: updates must link original';end if;
 if bundle->>'supersedes_release_id' is not null and not exists(select 1 from public.candidate_releases r where r.id=(bundle->>'supersedes_release_id')::uuid and r.publication_key='worth-a-dollar-'||season||'-week'||week||'-v1') then raise exception 'SLEEPER_BLOCKED: original update link invalid';end if;
 if new.expires_at is distinct from earliest or private.nfl_gate_time(bundle->>'sweat_until')<latest
  or private.nfl_gate_time(bundle->>'sweat_until')>latest+interval '12 hours' or private.nfl_gate_time(bundle->>'sweat_until') is null then raise exception 'SLEEPER_BLOCKED: exact earliest expiry and bounded sweat window required';end if;
 if bundle->'leg_keys' is distinct from keys or bundle->>'copy_text' is distinct from array_to_string(copies,E'\n')
  or jsonb_typeof(bundle->'parlay_legs') is distinct from 'array' or jsonb_array_length(bundle->'parlay_legs')<>array_length(ids,1)
  or exists(select 1 from jsonb_array_elements(shown) expected where not exists(select 1 from jsonb_array_elements(bundle->'parlay_legs') actual where actual->>'name'=expected->>'name' and actual->>'market'=expected->>'market')) then raise exception 'SLEEPER_BLOCKED: displayed ticket and exact leaf references must match';end if;
 insert into private.weekly_sleeper_reviews(release_id,evidence) values(new.id,new.candidates);
 return new;
end $function$
;

CREATE OR REPLACE FUNCTION private.publish(p_action text, p_payload jsonb, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.official_picks; g public.games; ch public.challenges; st public.challenge_stages; av public.analysis_versions; ent public.pick_entries; result_id uuid; entity_id uuid; v integer; gain integer; new_balance integer; receipt jsonb; k text; required_field text; kickoff timestamptz;
begin
 if not private.is_admin() then raise exception 'Admin access required'; end if;
 if octet_length(p_payload::text)>150000 then raise exception 'Publication exceeds 150 KB'; end if;
 perform pg_advisory_xact_lock(hashtext(p_request_id::text));
 select response into receipt from private.publish_receipts where request_id=p_request_id;
 if found then return receipt; end if;
 if p_action in ('market','entry','close','result') and coalesce(trim(p_payload->>'source'),'')='' then raise exception 'A source is required'; end if;
 if p_action='game' then
  if exists(select 1 from public.official_picks where game_id=(p_payload->>'id')::uuid) then raise exception 'Game details are locked once an official pick is published'; end if;
  if exists(select 1 from public.games where id=(p_payload->>'id')::uuid and kickoff<=now()) then raise exception 'A started game cannot be rewritten. Publish a correction in analysis history.'; end if;
  foreach required_field in array array['slug','away_team','home_team','kickoff','venue','slot'] loop
   if coalesce(trim(p_payload->>required_field),'')='' then raise exception 'Missing game field: %',required_field; end if;
  end loop;
  insert into public.games(id,slug,away_team,home_team,kickoff,venue,slot) values(coalesce((p_payload->>'id')::uuid,gen_random_uuid()),p_payload->>'slug',p_payload->>'away_team',p_payload->>'home_team',(p_payload->>'kickoff')::timestamptz,p_payload->>'venue',p_payload->>'slot') on conflict(id) do update set slug=excluded.slug,away_team=excluded.away_team,home_team=excluded.home_team,kickoff=excluded.kickoff,venue=excluded.venue,slot=excluded.slot returning id into entity_id;
  if nullif(p_payload->>'stage_id','') is not null then
   select * into st from public.challenge_stages where id=(p_payload->>'stage_id')::uuid for update;
   if not found then raise exception 'Stage not found'; end if;
   if exists(select 1 from public.official_picks where stage_id=st.id) then raise exception 'Cannot replace a matchup with an official pick'; end if;
   update public.challenge_stages set game_id=entity_id,status='ANALYSIS IN PROGRESS' where id=st.id;
  end if;
 elsif p_action='market' then
  if (p_payload->>'observed_at')::timestamptz>now()+interval '5 minutes' then raise exception 'Market timestamp cannot be in the future'; end if;
  insert into public.market_snapshots(game_id,observed_at,source,spread,moneyline,total,kind,notes) values((p_payload->>'game_id')::uuid,(p_payload->>'observed_at')::timestamptz,p_payload->>'source',p_payload->>'spread',p_payload->>'moneyline',p_payload->>'total',p_payload->>'kind',p_payload->>'notes') returning id into entity_id;
 elsif p_action='analysis' then
  perform 1 from public.games where id=(p_payload->>'game_id')::uuid for update;
  if not found then raise exception 'Game not found'; end if;
  select coalesce(max(version),0)+1 into v from public.analysis_versions where game_id=(p_payload->>'game_id')::uuid;
  insert into public.analysis_versions(game_id,version,title,sections,projections,raw_handoff,source) values((p_payload->>'game_id')::uuid,v,p_payload->>'title',coalesce(p_payload->'sections','{}'),coalesce(p_payload->'projections','{}'),p_payload->>'raw_handoff',coalesce(p_payload->>'source','Vegas Quant Ultra / owner handoff')) returning id into entity_id;
 elsif p_action='pick' then
  select * into g from public.games where id=(p_payload->>'game_id')::uuid for update;
  if not found or g.kickoff<=now() then raise exception 'Official recommendations must be published before kickoff'; end if;
  select * into av from public.analysis_versions where id=(p_payload->>'analysis_id')::uuid and game_id=g.id;
  if not found then raise exception 'Select a published analysis version for this game'; end if;
  foreach required_field in array array['selection','predicted_close','best_number','bet_grade','timing','why_like','why_lose','playable_number','pass_number','book','raw_handoff'] loop
   if coalesce(trim(p_payload->>required_field),'')='' then raise exception 'Missing required analyst field: %',required_field; end if;
  end loop;
  if nullif(p_payload->>'stage_id','') is not null then
   select * into st from public.challenge_stages where id=(p_payload->>'stage_id')::uuid;
   select * into ch from public.challenges where id=st.challenge_id for update;
   if st.game_id is distinct from g.id or st.stage_number<>ch.current_stage then raise exception 'Pick must match the current challenge stage'; end if;
   if ch.status in ('PASS / PAUSED','LOST','COMPLETED','OFFICIAL PLAY') then raise exception 'Challenge is paused, closed, or has an open pick'; end if;
   if (p_payload->>'stake_cents')::integer>ch.balance_cents then raise exception 'Stake exceeds challenge bankroll'; end if;
  end if;
  insert into public.official_picks(game_id,stage_id,analysis_id,market,selection,recommended_line,direction,odds,stake_cents,model_probability,market_probability,edge,confidence,risk,predicted_close,best_number,bet_grade,fear_index,timing,why_like,why_lose,playable_number,pass_number,book,raw_handoff,market_info_url,gambly_url,known_at_publication)
  values(g.id,st.id,av.id,p_payload->>'market',p_payload->>'selection',(p_payload->>'recommended_line')::numeric,nullif(p_payload->>'direction',''),(p_payload->>'odds')::numeric,(p_payload->>'stake_cents')::integer,(p_payload->>'model_probability')::numeric,(p_payload->>'market_probability')::numeric,(p_payload->>'edge')::numeric,(p_payload->>'confidence')::numeric,(p_payload->>'risk')::numeric,p_payload->>'predicted_close',p_payload->>'best_number',p_payload->>'bet_grade',(p_payload->>'fear_index')::numeric,p_payload->>'timing',p_payload->>'why_like',p_payload->>'why_lose',p_payload->>'playable_number',p_payload->>'pass_number',p_payload->>'book',p_payload->>'raw_handoff',nullif(p_payload->>'market_info_url',''),nullif(p_payload->>'gambly_url',''),jsonb_build_object('game',to_jsonb(g),'analysis',to_jsonb(av),'markets',(select coalesce(jsonb_agg(m order by observed_at desc),'[]') from public.market_snapshots m where m.game_id=g.id))) returning id into entity_id;
  if st.id is not null then
   update public.challenge_stages set status='OFFICIAL PLAY' where id=st.id;
   update public.challenges set status='OFFICIAL PLAY' where id=ch.id;
   insert into public.bankroll_transactions(challenge_id,pick_id,kind,amount_cents,balance_cents) values(ch.id,entity_id,'RESERVE',0,ch.balance_cents);
  end if;
 elsif p_action in ('entry','close','result','review') then
  select * into p from public.official_picks where id=(p_payload->>'pick_id')::uuid for update;
  if not found then raise exception 'Official pick not found'; end if;
  select games.kickoff into kickoff from public.games where id=p.game_id;
  if p_action='entry' then
   if (p_payload->>'bet_at')::timestamptz>=kickoff or (p_payload->>'bet_at')::timestamptz>now()+interval '5 minutes' then raise exception 'Actual bet time must precede kickoff and cannot be future-dated'; end if;
   if exists(select 1 from public.pick_results where pick_id=p.id) then raise exception 'Cannot add an entry after settlement'; end if;
   if p.market<>'Moneyline' and (p_payload->>'line') is null then raise exception 'Actual line required'; end if;
   if p.market='Moneyline' and (p_payload->>'line') is not null then raise exception 'Moneyline has no spread or total line'; end if;
   insert into public.pick_entries(pick_id,line,odds,source,bet_at) values(p.id,(p_payload->>'line')::numeric,(p_payload->>'odds')::numeric,p_payload->>'source',(p_payload->>'bet_at')::timestamptz) returning id into entity_id;
  elsif p_action='close' then
   if now()<kickoff then raise exception 'Record the close after kickoff'; end if;
   if (p_payload->>'observed_at')::timestamptz>kickoff or (p_payload->>'observed_at')::timestamptz<kickoff-interval '1 hour' then raise exception 'Closing timestamp must be within the hour before kickoff'; end if;
   if p.market<>'Moneyline' and (p_payload->>'line') is null then raise exception 'Closing line required'; end if;
   if p.market='Moneyline' and (p_payload->>'line') is not null then raise exception 'Moneyline has no spread or total line'; end if;
   insert into public.closing_lines(pick_id,line,odds,source,observed_at) values(p.id,(p_payload->>'line')::numeric,(p_payload->>'odds')::numeric,p_payload->>'source',(p_payload->>'observed_at')::timestamptz) returning id into entity_id;
  elsif p_action='result' then
   if now()<kickoff then raise exception 'Cannot settle before kickoff'; end if;
   select * into ent from public.pick_entries where pick_id=p.id;
   if not found then raise exception 'Confirm actual bet entry before settlement'; end if;
   if coalesce((p_payload->>'no_bet')::boolean,false) then raise exception 'Only confirmed actual bets can settle'; end if;
   gain=case p_payload->>'result' when 'WIN' then round(p.stake_cents*case when ent.odds>0 then ent.odds/100 else 100/abs(ent.odds) end)::integer when 'LOSS' then -p.stake_cents when 'PUSH' then 0 when 'VOID' then 0 else null end;
   if gain is null then raise exception 'Invalid result'; end if;
   if p.stage_id is not null then
    select * into st from public.challenge_stages where id=p.stage_id;
    select * into ch from public.challenges where id=st.challenge_id for update;
    new_balance=ch.balance_cents+gain;
   end if;
   insert into public.pick_results(pick_id,result,away_score,home_score,profit_cents,bankroll_cents,source) values(p.id,p_payload->>'result',(p_payload->>'away_score')::integer,(p_payload->>'home_score')::integer,gain,new_balance,p_payload->>'source') returning id into entity_id;
   if p.stage_id is not null then
    update public.challenge_stages set status=case p_payload->>'result' when 'WIN' then 'WON' when 'LOSS' then 'LOST' else 'PUSH' end where id=st.id;
    update public.challenges set balance_cents=new_balance,status=case when new_balance=0 then 'LOST' when st.stage_number=5 then 'COMPLETED' when p_payload->>'result'='LOSS' then 'PASS / PAUSED' when p_payload->>'result'='WIN' then 'WON' else 'PUSH' end,current_stage=case when new_balance>0 and st.stage_number<5 then st.stage_number+1 else st.stage_number end,pause_reason=case when p_payload->>'result'='LOSS' and new_balance>0 then 'Losing leg; explicit resume required for remaining capital.' else null end where id=ch.id;
    insert into public.bankroll_transactions(challenge_id,pick_id,kind,amount_cents,balance_cents) values(ch.id,p.id,'SETTLEMENT',gain,new_balance);
   end if;
  else
   if not exists(select 1 from public.pick_results where pick_id=p.id) then raise exception 'Settle pick before process grading'; end if;
   insert into public.process_reviews(pick_id,grade,classification,lessons) values(p.id,p_payload->>'grade',p_payload->>'classification',p_payload->>'lessons') returning id into entity_id;
  end if;
 elsif p_action in ('pause','resume') then
  select * into ch from public.challenges where id=(p_payload->>'challenge_id')::uuid for update;
  if not found then raise exception 'Challenge not found'; end if;
  if ch.status in ('OFFICIAL PLAY','LOST','COMPLETED') then raise exception 'Cannot pause or resume a closed challenge or an open official play'; end if;
  if coalesce(trim(p_payload->>'reason'),'')='' then raise exception 'A reason is required'; end if;
  if p_action='pause' then
   update public.challenges set status='PASS / PAUSED',pause_reason=p_payload->>'reason' where id=ch.id;
   update public.challenge_stages set status='PASS / PAUSED',pass_reason=p_payload->>'reason' where challenge_id=ch.id and stage_number=ch.current_stage;
  else
   if ch.status<>'PASS / PAUSED' then raise exception 'Only a paused challenge can resume'; end if;
   v=coalesce((p_payload->>'next_stage')::integer,ch.current_stage);
   if v<ch.current_stage or v>5 then raise exception 'Choose the current or a later stage'; end if;
   if exists(select 1 from public.official_picks op join public.challenge_stages cs on cs.id=op.stage_id where cs.challenge_id=ch.id and cs.stage_number=v) then raise exception 'This stage already has a pick'; end if;
   update public.challenges set status='ANALYSIS IN PROGRESS',pause_reason=null,current_stage=v where id=ch.id;
   update public.challenge_stages set status='ANALYSIS IN PROGRESS' where challenge_id=ch.id and stage_number=v;
  end if;
  entity_id=ch.id;
  insert into public.audit_events(entity,entity_id,action,detail) values('challenge_decision',ch.id,upper(p_action),p_payload);
 elsif p_action='new_challenge' then
  if exists(select 1 from public.challenges where status not in ('COMPLETED','LOST')) then raise exception 'Complete the active challenge before creating another'; end if;
  insert into public.challenges default values returning id into entity_id;
  insert into public.challenge_stages(challenge_id,stage_number,slot) select entity_id,n,case n when 1 then 'Thursday Night Football' when 2 then 'Sunday · 1 PM' when 3 then 'Sunday · 4 PM' when 4 then 'Sunday Night Football' else 'Monday Night Football' end from generate_series(1,5) n;
  insert into public.bankroll_transactions(challenge_id,kind,amount_cents,balance_cents) values(entity_id,'START',2000,2000);
 else raise exception 'Unknown publishing action'; end if;
 receipt=jsonb_build_object('id',entity_id,'action',p_action);
 insert into private.publish_receipts(request_id,action,response) values(p_request_id,p_action,receipt);
 return receipt;
end $function$
;
CREATE TRIGGER enforce_nfl_selection_gate BEFORE INSERT ON public.candidate_releases FOR EACH ROW WHEN (((NOT private.is_research_release(new.candidates)) AND (NOT COALESCE(private.is_weekly_sleeper(new.candidates), false)))) EXECUTE FUNCTION private.enforce_nfl_selection_gate();
CREATE TRIGGER enforce_research_board BEFORE INSERT ON public.candidate_releases FOR EACH ROW WHEN (private.is_research_release(new.candidates)) EXECUTE FUNCTION private.enforce_research_board();
CREATE TRIGGER enforce_weekly_sleeper AFTER INSERT ON public.candidate_releases FOR EACH ROW WHEN (private.is_weekly_sleeper(new.candidates)) EXECUTE FUNCTION private.enforce_weekly_sleeper();
CREATE TRIGGER enqueue_price_push AFTER INSERT ON public.candidate_releases FOR EACH ROW EXECUTE FUNCTION private.enqueue_price_push();
CREATE TRIGGER prevent_rewrite BEFORE DELETE OR UPDATE ON public.candidate_releases FOR EACH ROW EXECUTE FUNCTION private.immutable();
CREATE TRIGGER audit_change AFTER INSERT ON public.edge_releases FOR EACH ROW EXECUTE FUNCTION private.audit_change();
CREATE TRIGGER guard_nfl_edge_release BEFORE INSERT ON public.edge_releases FOR EACH ROW EXECUTE FUNCTION private.guard_nfl_edge_release();
CREATE TRIGGER prevent_rewrite BEFORE DELETE OR UPDATE ON public.edge_releases FOR EACH ROW EXECUTE FUNCTION private.immutable();
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON public.official_picks FOR EACH ROW EXECUTE FUNCTION private.audit_change();
CREATE TRIGGER capture_edge_release AFTER INSERT ON public.official_picks FOR EACH ROW EXECUTE FUNCTION private.capture_edge_release();
CREATE TRIGGER enforce_nfl_selection_gate BEFORE INSERT ON public.official_picks FOR EACH ROW EXECUTE FUNCTION private.enforce_nfl_selection_gate();
CREATE TRIGGER enqueue_official_push AFTER INSERT ON public.official_picks FOR EACH ROW EXECUTE FUNCTION private.enqueue_pick_push();
CREATE TRIGGER official_picks_cite_bible_rules BEFORE INSERT ON public.official_picks FOR EACH ROW EXECUTE FUNCTION private.cite_bible_rules();
CREATE TRIGGER prevent_rewrite BEFORE DELETE OR UPDATE ON public.official_picks FOR EACH ROW EXECUTE FUNCTION private.immutable();
grant insert,select on public.candidate_releases,public.official_picks,public.edge_releases to service_role;
revoke all on function private.publish(text,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function private.publish(text,jsonb,uuid) to fixture_admin;

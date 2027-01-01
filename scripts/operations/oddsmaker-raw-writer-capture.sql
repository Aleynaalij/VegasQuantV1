-- Offline actual producer capture adapters; requires current NBA/NFL schema and raw inbox.
begin;
-- Actual NBA research RPC payload capture. No publish function is called.
-- Source observation/game are resolved from authoritative current DB rows, but
-- these are hints until a separately administered source reviewer validates them.
create function private.oddsmaker_capture_nba_research(p jsonb) returns text language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare o public.nba_observations; g public.nba_games;
begin
 if jsonb_typeof(p) is distinct from 'object' then raise exception 'ODDSMAKER_RAW_DRAFT_INVALID';end if;
 select * into o from public.nba_observations where id=(p->>'observation_id')::uuid and kind='prop';
 if not found then raise exception 'ODDSMAKER_NBA_OBSERVATION_UNKNOWN';end if;
 select * into g from public.nba_games where id=o.game_id for share;
 if not found or g.tipoff_tbd or g.tipoff<=clock_timestamp() then raise exception 'ODDSMAKER_NBA_GAME_UNKNOWN';end if;
 if p->>'market' is distinct from o.payload->>'market' or p->>'book' is distinct from o.payload->>'book' then raise exception 'ODDSMAKER_NBA_MARKET_MISMATCH';end if;
 return private.oddsmaker_admit_raw_proposal('nba_research_legs',p,jsonb_build_object('sourceRoute','private.publish_nba_research_leg','observation',to_jsonb(o),'game',to_jsonb(g),'independentlyVerified',false),g.tipoff);
end $$;
-- Actual manual official pick RPC body capture with the existing real admin guard.
-- The browser is never given producer or verifier credentials; it can only reach
-- this separately scoped authenticated RPC after normal account authorization.
create function private.oddsmaker_capture_official_nfl(p_action text,p_payload jsonb,p_request_id uuid) returns text
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare g public.games; a public.analysis_versions; actor uuid;
begin
 if not private.is_admin() then raise exception 'Admin access required';end if;
 actor:=auth.uid();
 if actor is null or p_request_id is null or p_action is distinct from 'pick' then raise exception 'ODDSMAKER_OFFICIAL_CAPTURE_SCOPE';end if;
 select * into g from public.games where id=(p_payload->>'game_id')::uuid for share;
 if not found or upper(g.sport) is distinct from 'NFL' or g.kickoff_tbd or g.kickoff<=clock_timestamp() then raise exception 'ODDSMAKER_OFFICIAL_SCOPE';end if;
 select * into a from public.analysis_versions where id=(p_payload->>'analysis_id')::uuid and game_id=g.id for share;
 if not found then raise exception 'ODDSMAKER_OFFICIAL_ANALYSIS_UNKNOWN';end if;
 if p_payload->>'stage_id' is not null and not exists(select 1 from public.challenge_stages st where st.id=(p_payload->>'stage_id')::uuid and st.game_id=g.id) then raise exception 'ODDSMAKER_OFFICIAL_STAGE_UNKNOWN';end if;
 return private.oddsmaker_admit_raw_proposal('official_picks',p_payload,jsonb_build_object('sourceRoute','public.publish','action',p_action,'requestId',p_request_id,'actor',actor,'game',to_jsonb(g),'analysis',to_jsonb(a),'independentlyVerified',false),g.kickoff);
end $$;

revoke all on function private.oddsmaker_capture_nba_research(jsonb),private.oddsmaker_capture_official_nfl(text,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function private.oddsmaker_capture_nba_research(jsonb) to vq_oddsmaker_intake_producer;
grant execute on function private.oddsmaker_capture_official_nfl(text,jsonb,uuid) to authenticated;
commit;

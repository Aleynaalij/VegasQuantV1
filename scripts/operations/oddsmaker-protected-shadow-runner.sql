-- Review-only protected shadow runner glue; no provisioning, credentials or live schema apply.
begin;
create role vq_oddsmaker_shadow_observer nologin;
create table private.oddsmaker_shadow_environment(
 singleton boolean primary key check(singleton), identity uuid unique not null,
 purpose text not null check(purpose='DISPOSABLE_SHADOW_ONLY')
);
create trigger immutable before update or delete on private.oddsmaker_shadow_environment for each row execute function private.oddsmaker_intake_immutable();
create trigger no_erase before truncate on private.oddsmaker_shadow_environment for each statement execute function private.oddsmaker_intake_immutable();
revoke all on private.oddsmaker_shadow_environment from public,anon,authenticated,service_role,vq_oddsmaker_shadow_operator,vq_oddsmaker_shadow_observer;
create function private.oddsmaker_shadow_preflight(eid uuid,aid uuid,expected jsonb,expires timestamptz,expected_version bigint,expected_execution text) returns boolean
language sql security definer set search_path='' as $$
select current_database()='oddsmaker_fixture'
 and exists(select 1 from private.oddsmaker_shadow_environment e where singleton and identity=eid and purpose='DISPOSABLE_SHADOW_ONLY')
 and exists(select 1 from private.oddsmaker_shadow_approvals a join private.oddsmaker_intake_policy p on p.singleton
 where a.id=aid and a.expires_at=expires and a.expires_at>clock_timestamp()
 and a.expires_at<=a.approved_at+interval '30 minutes' and a.scope=expected
 and a.scope_hash=encode(sha256(convert_to(expected::text,'UTF8')),'hex')
 and jsonb_array_length(a.scope)=1 and (a.scope->0->>'credits')::integer=1
 and a.policy_version=p.version and p.version=expected_version and a.execution=expected_execution and a.execution=p.raw_execution_scope and p.mode='SHADOW')
$$;
create function private.oddsmaker_shadow_reservation_seen(aid uuid,cid uuid,requested_url text) returns boolean
language sql security definer set search_path='' as $$
select exists(select 1 from private.oddsmaker_shadow_claims c join private.oddsmaker_shadow_reservations r using(approval_id)
 where c.approval_id=aid and c.claim_id=cid and r.ordinal=0 and r.url=requested_url and r.credits=1)
$$;
revoke all on function private.oddsmaker_shadow_preflight(uuid,uuid,jsonb,timestamptz,bigint,text),private.oddsmaker_shadow_reservation_seen(uuid,uuid,text) from public,anon,authenticated,service_role,vq_oddsmaker_intake_producer,vq_oddsmaker_intake_reader,vq_oddsmaker_intake_auditor,vq_oddsmaker_verifier,vq_oddsmaker_nfl_verifier,vq_oddsmaker_shadow_operator,vq_oddsmaker_shadow_observer;
grant usage on schema private to vq_oddsmaker_shadow_observer;
grant execute on function private.oddsmaker_shadow_preflight(uuid,uuid,jsonb,timestamptz,bigint,text) to vq_oddsmaker_shadow_operator,vq_oddsmaker_shadow_observer;
grant execute on function private.oddsmaker_shadow_reservation_seen(uuid,uuid,text) to vq_oddsmaker_shadow_observer;
create function private.oddsmaker_shadow_counts() returns jsonb language sql stable security definer set search_path='' as $$
select jsonb_build_array((select count(*) from public.candidate_releases),(select count(*) from public.official_picks),(select count(*) from public.nba_research_legs),(select count(*) from public.edge_releases),(select count(*) from private.push_deliveries))
$$;
revoke all on function private.oddsmaker_shadow_counts() from public,anon,authenticated,service_role,vq_oddsmaker_shadow_operator,vq_oddsmaker_intake_producer,vq_oddsmaker_intake_reader,vq_oddsmaker_intake_auditor,vq_oddsmaker_verifier,vq_oddsmaker_nfl_verifier;
grant execute on function private.oddsmaker_shadow_counts() to vq_oddsmaker_shadow_observer;
commit;

-- Review-only, disposable shadow-budget fixture. NO production migration.
-- Install after odds intake policy. No approvals or credentials provisioned.
begin;
create role vq_oddsmaker_shadow_operator nologin;
create table private.oddsmaker_shadow_approvals(
 id uuid primary key, policy_version bigint not null, execution text not null check(execution in ('OFFLINE_SYNTHETIC','REAL')),
 scope jsonb not null, scope_hash text not null check(scope_hash~'^[a-f0-9]{64}$'),
 expires_at timestamptz not null, approved_at timestamptz not null default clock_timestamp(),
 check(jsonb_typeof(scope)='array' and jsonb_array_length(scope) between 1 and 2),
 check(expires_at>approved_at and expires_at<=approved_at+interval '24 hours')
);
create table private.oddsmaker_shadow_claims(
 approval_id uuid primary key references private.oddsmaker_shadow_approvals,
 claim_id uuid unique not null default gen_random_uuid(), claimed_at timestamptz not null default clock_timestamp()
);
create table private.oddsmaker_shadow_reservations(
 approval_id uuid not null references private.oddsmaker_shadow_claims(approval_id), ordinal integer not null check(ordinal between 0 and 1),
 url text not null, credits integer not null check(credits between 1 and 4),
 reserved_at timestamptz not null default clock_timestamp(), primary key(approval_id,ordinal)
);
do $$
declare tab text;
begin
 foreach tab in array array['oddsmaker_shadow_approvals','oddsmaker_shadow_claims','oddsmaker_shadow_reservations'] loop
 execute format('create trigger immutable before update or delete on private.%I for each row execute function private.oddsmaker_intake_immutable()',tab);
 execute format('create trigger no_erase before truncate on private.%I for each statement execute function private.oddsmaker_intake_immutable()',tab);
 execute format('revoke all on private.%I from public,anon,authenticated,service_role,vq_oddsmaker_shadow_operator',tab);
 end loop;
end $$;
create function private.oddsmaker_claim_shadow(aid uuid,expected jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare a private.oddsmaker_shadow_approvals; pol private.oddsmaker_intake_policy; claim uuid; plan jsonb;
begin
 select * into pol from private.oddsmaker_intake_policy where singleton for share;
 if not found or pol.mode<>'SHADOW' then raise exception 'ODDSMAKER_SHADOW_NOT_ENABLED';end if;
 select * into a from private.oddsmaker_shadow_approvals where id=aid for update;
 if not found or a.expires_at<=clock_timestamp() or a.policy_version<>pol.version or a.execution<>pol.raw_execution_scope
 or a.scope is distinct from expected or a.scope_hash is distinct from encode(sha256(convert_to(expected::text,'UTF8')),'hex')
 then raise exception 'ODDSMAKER_SHADOW_APPROVAL_MISMATCH';end if;
 if (select count(distinct x->>'sport') from jsonb_array_elements(a.scope) x)<>jsonb_array_length(a.scope)
 or (select sum((x->>'credits')::integer) from jsonb_array_elements(a.scope) x)>8 then raise exception 'ODDSMAKER_SHADOW_CAP';end if;
 for plan in select value from jsonb_array_elements(a.scope) loop
 if coalesce(plan->>'sport','') not in ('nba','nfl') or coalesce(plan->>'eventId','')!~'^[a-f0-9]{32}$'
 or coalesce((plan->>'credits')::integer,0) not between 1 and 4
 or jsonb_typeof(plan->'candidates') is distinct from 'array' or jsonb_array_length(plan->'candidates') not between 1 and 64
 or coalesce(plan->>'url','') not like 'https://api.the-odds-api.com/v4/sports/%/odds?%' or strpos(lower(plan->>'url'),'apikey')>0
 then raise exception 'ODDSMAKER_SHADOW_SCOPE';end if;
 end loop;
 insert into private.oddsmaker_shadow_claims(approval_id) values(aid) on conflict do nothing returning claim_id into claim;
 if not found then raise exception 'ODDSMAKER_SHADOW_ALREADY_CLAIMED';end if;
 return claim;
end $$;
create function private.oddsmaker_reserve_shadow(aid uuid,cid uuid,idx integer,requested_url text) returns integer
language plpgsql security definer set search_path='' as $$
declare a private.oddsmaker_shadow_approvals; p private.oddsmaker_intake_policy; n integer; total integer;
begin
 select * into p from private.oddsmaker_intake_policy where singleton for share;
 if not found or p.mode<>'SHADOW' then raise exception 'ODDSMAKER_SHADOW_NOT_ENABLED';end if;
 select * into a from private.oddsmaker_shadow_approvals where id=aid for update;
 if not found or a.expires_at<=clock_timestamp() or a.policy_version<>p.version or a.execution<>p.raw_execution_scope
 or idx is null or idx<0 or idx>=jsonb_array_length(a.scope)
 or requested_url is distinct from a.scope->idx->>'url'
 or not exists(select 1 from private.oddsmaker_shadow_claims c where c.approval_id=aid and c.claim_id=cid)
 then raise exception 'ODDSMAKER_SHADOW_RESERVATION_SCOPE';end if;
 n:=(a.scope->idx->>'credits')::integer;
 if n is null or n not between 1 and 4 then raise exception 'ODDSMAKER_SHADOW_CAP';end if;
 select coalesce(sum(credits),0) into total from private.oddsmaker_shadow_reservations where approval_id=aid;
 if total+n>8 then raise exception 'ODDSMAKER_SHADOW_CAP';end if;
 insert into private.oddsmaker_shadow_reservations(approval_id,ordinal,url,credits) values(aid,idx,requested_url,n) on conflict do nothing;
 if not found then raise exception 'ODDSMAKER_SHADOW_ALREADY_RESERVED';end if;
 return n;
end $$;
revoke all on function private.oddsmaker_claim_shadow(uuid,jsonb),private.oddsmaker_reserve_shadow(uuid,uuid,integer,text) from public,anon,authenticated,service_role,vq_oddsmaker_intake_producer,vq_oddsmaker_intake_reader,vq_oddsmaker_intake_auditor,vq_oddsmaker_verifier,vq_oddsmaker_nfl_verifier;
grant usage on schema private to vq_oddsmaker_shadow_operator;
grant execute on function private.oddsmaker_claim_shadow(uuid,jsonb),private.oddsmaker_reserve_shadow(uuid,uuid,integer,text) to vq_oddsmaker_shadow_operator;
commit;

-- Offline intake contract only. Never run in hosted production.
begin;
create role vq_oddsmaker_intake_producer nologin noinherit;
create role vq_oddsmaker_intake_reader nologin noinherit;
create role vq_oddsmaker_intake_auditor nologin noinherit;
create table private.oddsmaker_intake_policy(singleton boolean primary key check(singleton),mode text not null check(mode in ('OFF','SHADOW','ENFORCE')),version bigint not null check(version>0),publisher_principal text not null);
insert into private.oddsmaker_intake_policy values(true,'OFF',1,'fixture-publisher');
create table private.oddsmaker_pending(
 id text primary key, kind text not null check(kind in ('nba_research_legs','candidate_releases','official_picks')),
 pending_hash text unique not null check(pending_hash ~ '^[a-f0-9]{64}$'), payload jsonb not null, pick_fingerprints text[] not null,
 submitted_at timestamptz not null, submitted_by text not null, policy_version bigint not null
);
create table private.oddsmaker_intake_audit(
 audit_id text primary key, pending_id text not null references private.oddsmaker_pending(id), outcome text not null check(outcome in ('HOLD','CHALLENGE','SUPPORT')),
 reason text not null, missing_roles text[] not null, evidence jsonb, recorded_at timestamptz not null default clock_timestamp(),
 check(outcome='HOLD' or evidence is not null), check(outcome='HOLD' or cardinality(missing_roles)=0)
);
create function private.oddsmaker_intake_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'ODDSMAKER_INTAKE_IMMUTABLE';end $$;
create trigger immutable before update or delete on private.oddsmaker_pending for each row execute function private.oddsmaker_intake_immutable();
create trigger immutable before update or delete on private.oddsmaker_intake_audit for each row execute function private.oddsmaker_intake_immutable();
create trigger no_erase before truncate on private.oddsmaker_pending for each statement execute function private.oddsmaker_intake_immutable();
create trigger no_erase before truncate on private.oddsmaker_intake_audit for each statement execute function private.oddsmaker_intake_immutable();
revoke all on private.oddsmaker_pending,private.oddsmaker_intake_audit,private.oddsmaker_intake_policy from public,anon,authenticated,service_role,vq_oddsmaker_intake_producer,vq_oddsmaker_intake_reader,vq_oddsmaker_intake_auditor;
-- The caller cannot select a mode. OFF never queues; SHADOW and ENFORCE intake
-- store proposal only, not live candidate_releases. ENFORCE writer linkage is future.
create function private.oddsmaker_submit_pending(p jsonb) returns text language plpgsql security definer set search_path='' as $$
declare pol private.oddsmaker_intake_policy; prior private.oddsmaker_pending; fp text[]; ts timestamptz;
begin
 select * into pol from private.oddsmaker_intake_policy where singleton for share;
 if not found then raise exception 'ODDSMAKER_INTAKE_POLICY_MISSING'; end if;
 if pol.mode='OFF' then return 'OFF'; end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'ODDSMAKER_UNSAFE_SNAPSHOT';end if;
 if p->>'kind' is null or p->>'kind' not in ('nba_research_legs','candidate_releases','official_picks')
 or p->>'id' is null or trim(p->>'id')='' or p->>'publisher' is distinct from pol.publisher_principal
 or p->>'pendingHash' is null or p->>'pendingHash'!~'^[a-f0-9]{64}$'
 or p->'payload' is null or jsonb_typeof(p->'pickFingerprints') is distinct from 'array' then raise exception 'ODDSMAKER_PENDING_INVALID';end if;
 select array_agg(value order by ordinality) into fp from jsonb_array_elements_text(p->'pickFingerprints') with ordinality;
 if fp is null or cardinality(fp) not between 1 and 32 or exists(select 1 from unnest(fp) f where f!~'^[a-f0-9]{64}$') or cardinality(fp)<>(select count(distinct f) from unnest(fp) f)
 then raise exception 'ODDSMAKER_PENDING_INVENTORY';end if;
 ts:=(p->>'submittedAt')::timestamptz;
 if ts is null or ts>clock_timestamp() then raise exception 'ODDSMAKER_PENDING_TIME'; end if;
 perform pg_advisory_xact_lock(hashtextextended('oddsmaker-intake:'||(p->>'id'),0));
 select * into prior from private.oddsmaker_pending where id=p->>'id';
 if found then
 if prior.kind=p->>'kind' and prior.pending_hash=p->>'pendingHash' and prior.payload=p->'payload' and prior.pick_fingerprints=fp and prior.submitted_at=ts and prior.submitted_by=p->>'publisher' and prior.policy_version=pol.version then return 'EXACT_REPLAY';end if;
 raise exception 'ODDSMAKER_PENDING_REWRITE';end if;
 insert into private.oddsmaker_pending values(p->>'id',p->>'kind',p->>'pendingHash',p->'payload',fp,ts,p->>'publisher',pol.version);
 return 'QUEUED';
end $$;
create function private.oddsmaker_read_pending(max_rows integer) returns setof private.oddsmaker_pending
language plpgsql security definer set search_path='' as $$
begin
 if max_rows is null or max_rows not between 1 and 100 then raise exception 'ODDSMAKER_READER_RANGE';end if;
 return query select * from private.oddsmaker_pending order by submitted_at,id limit max_rows;
end $$;
create function private.oddsmaker_record_hold(p_id text,a_id text,why text,missing text[]) returns void
language plpgsql security definer set search_path='' as $$
begin
 if why not in ('MISSING_SOURCE','REVIEWER_UNAVAILABLE','TIMEOUT','CONTRADICTION') or missing is null
 or exists(select 1 from unnest(missing) r where r not in ('MARKET','AVAILABILITY','MATCHUP')) then raise exception 'ODDSMAKER_HOLD_INVALID';end if;
 insert into private.oddsmaker_intake_audit(audit_id,pending_id,outcome,reason,missing_roles) values(a_id,p_id,'HOLD',why,missing);
end $$;
revoke all on function private.oddsmaker_submit_pending(jsonb),private.oddsmaker_read_pending(integer),private.oddsmaker_record_hold(text,text,text,text[]),private.oddsmaker_intake_immutable() from public,anon,authenticated,service_role,vq_oddsmaker_intake_producer,vq_oddsmaker_intake_reader,vq_oddsmaker_intake_auditor;
grant usage on schema private to vq_oddsmaker_intake_producer,vq_oddsmaker_intake_reader,vq_oddsmaker_intake_auditor;
grant execute on function private.oddsmaker_submit_pending(jsonb) to vq_oddsmaker_intake_producer;
grant execute on function private.oddsmaker_read_pending(integer) to vq_oddsmaker_intake_reader;
grant execute on function private.oddsmaker_record_hold(text,text,text,text[]) to vq_oddsmaker_intake_auditor;
commit;

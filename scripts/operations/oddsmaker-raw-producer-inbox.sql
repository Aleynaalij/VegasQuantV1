-- Review-only raw producer inbox. Not a migration; no hosted apply.
begin;
create table private.oddsmaker_producer_drafts(
 admission_seq bigint generated always as identity primary key,
 draft_id text unique not null,kind text not null check(kind='candidate_releases'),
 payload jsonb not null,producer_hints jsonb not null,canonical_hash text not null check(canonical_hash~'^[a-f0-9]{64}$'),
 admitted_at timestamptz not null default clock_timestamp(),policy_version bigint not null
);
create table private.oddsmaker_producer_draft_outcomes(
 draft_id text primary key references private.oddsmaker_producer_drafts(draft_id),
 outcome text not null check(outcome in ('HOLD','SHADOW_SUPPORT')), reason text not null, evidence jsonb,
 recorded_at timestamptz not null default clock_timestamp(),
 check((outcome='SHADOW_SUPPORT')=(evidence is not null))
);
create trigger immutable before update or delete on private.oddsmaker_producer_drafts for each row execute function private.oddsmaker_intake_immutable();
create trigger immutable before update or delete on private.oddsmaker_producer_draft_outcomes for each row execute function private.oddsmaker_intake_immutable();
create trigger no_erase before truncate on private.oddsmaker_producer_drafts for each statement execute function private.oddsmaker_intake_immutable();
create trigger no_erase before truncate on private.oddsmaker_producer_draft_outcomes for each statement execute function private.oddsmaker_intake_immutable();
revoke all on private.oddsmaker_producer_drafts,private.oddsmaker_producer_draft_outcomes from public,anon,authenticated,service_role,vq_oddsmaker_intake_producer,vq_oddsmaker_intake_reader,vq_oddsmaker_intake_auditor;
-- Raw proposals are not review permits. SQL's JSONB canonical hash is for exact
-- admission dedup; the independent reviewer must reconstruct authoritative Pick[]
-- and verify the separate signed pending/source hash. Neither an unverified hint nor
-- a SHADOW_SUPPORT observation may issue a permit or call a publisher.
create function private.oddsmaker_admit_raw_draft(p jsonb,h jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare pol private.oddsmaker_intake_policy; digest text; existing private.oddsmaker_producer_drafts;
begin
 select * into pol from private.oddsmaker_intake_policy where singleton for share;
 if not found then raise exception 'ODDSMAKER_INTAKE_POLICY_MISSING';end if;
 if pol.mode='OFF' then return 'OFF';end if;
 if pol.mode<>'SHADOW' then raise exception 'ODDSMAKER_RAW_SHADOW_ONLY';end if;
 if jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(p->'candidates') is distinct from 'array'
 or jsonb_array_length(p->'candidates') not between 1 and 32 or p->>'publication_key' is null or h is null
 then raise exception 'ODDSMAKER_RAW_DRAFT_INVALID';end if;
 digest:=encode(sha256(convert_to(jsonb_build_array('oddsmaker-raw-draft/sql-v1',pol.version,p,h)::text,'UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtextextended('oddsmaker-raw:'||digest,0));
 select * into existing from private.oddsmaker_producer_drafts where draft_id=digest;
 if found then
  if existing.payload is distinct from p or existing.producer_hints is distinct from h then raise exception 'ODDSMAKER_RAW_DRAFT_COLLISION';end if;
  return digest;
 end if;
 insert into private.oddsmaker_producer_drafts(draft_id,kind,payload,producer_hints,canonical_hash,policy_version) values(digest,'candidate_releases',p,h,digest,pol.version);
 return digest;
end $$;
create function private.oddsmaker_read_unresolved_drafts(max_rows integer) returns setof private.oddsmaker_producer_drafts
language plpgsql security definer set search_path='' as $$
begin
 if max_rows is null or max_rows not between 1 and 100 then raise exception 'ODDSMAKER_READER_RANGE';end if;
 return query select d.* from private.oddsmaker_producer_drafts d where not exists(select 1 from private.oddsmaker_producer_draft_outcomes a where a.draft_id=d.draft_id)
 order by d.admission_seq limit max_rows;
end $$;
create function private.oddsmaker_record_raw_outcome(d_id text,o text,r text,e jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare prior private.oddsmaker_producer_draft_outcomes;
begin
 if o not in ('HOLD','SHADOW_SUPPORT') or coalesce(trim(r),'')='' or (o='SHADOW_SUPPORT')<>(e is not null) then raise exception 'ODDSMAKER_RAW_OUTCOME_INVALID';end if;
 perform pg_advisory_xact_lock(hashtextextended('oddsmaker-raw-outcome:'||d_id,0));
 select * into prior from private.oddsmaker_producer_draft_outcomes where draft_id=d_id;
 if found then
 if prior.outcome=o and prior.reason=r and prior.evidence is not distinct from e then return 'EXACT_REPLAY';end if;
 raise exception 'ODDSMAKER_RAW_OUTCOME_REWRITE';
 end if;
 insert into private.oddsmaker_producer_draft_outcomes(draft_id,outcome,reason,evidence) values(d_id,o,r,e);
 return 'RECORDED';
end $$;
revoke all on function private.oddsmaker_admit_raw_draft(jsonb,jsonb),private.oddsmaker_read_unresolved_drafts(integer),private.oddsmaker_record_raw_outcome(text,text,text,jsonb) from public,anon,authenticated,service_role,vq_oddsmaker_intake_producer,vq_oddsmaker_intake_reader,vq_oddsmaker_intake_auditor;
grant execute on function private.oddsmaker_admit_raw_draft(jsonb,jsonb) to vq_oddsmaker_intake_producer;
grant execute on function private.oddsmaker_read_unresolved_drafts(integer) to vq_oddsmaker_intake_reader;
-- Separate independent verifier may record reviewed shadow evidence; auditor only HOLD.
grant execute on function private.oddsmaker_record_raw_outcome(text,text,text,jsonb) to vq_oddsmaker_nfl_verifier;
create function private.oddsmaker_record_raw_hold(d_id text,r text) returns text language sql security definer set search_path='' as $$select private.oddsmaker_record_raw_outcome(d_id,'HOLD',r,null)$$;
revoke all on function private.oddsmaker_record_raw_hold(text,text) from public,anon,authenticated,service_role;
grant execute on function private.oddsmaker_record_raw_hold(text,text) to vq_oddsmaker_intake_auditor;
commit;

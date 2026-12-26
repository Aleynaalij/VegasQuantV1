-- Review-only durable raw producer inbox. No production migration.
begin;
alter table private.oddsmaker_intake_policy add column raw_retry_seconds integer not null default 30 check(raw_retry_seconds between 1 and 300), add column raw_execution_scope text not null default 'OFFLINE_SYNTHETIC' check(raw_execution_scope in ('OFFLINE_SYNTHETIC','REAL'));
create table private.oddsmaker_producer_drafts(
 admission_seq bigint generated always as identity primary key,
 draft_id text unique not null,kind text not null check(kind in ('candidate_releases','nba_research_legs','official_picks')),
 payload jsonb not null,producer_hints jsonb not null,canonical_hash text not null check(canonical_hash~'^[a-f0-9]{64}$'),
 admitted_at timestamptz not null default clock_timestamp(),policy_version bigint not null,expires_at timestamptz not null
);
create table private.oddsmaker_producer_draft_outcomes(
 draft_id text not null references private.oddsmaker_producer_drafts(draft_id),
 attempt integer not null check(attempt between 1 and 3),outcome text not null check(outcome in ('HOLD','SHADOW_SUPPORT','SHADOW_RECHECK','REVIEW_SUPPORT')), reason text not null,evidence jsonb,
 recorded_at timestamptz not null default clock_timestamp(),retry_after timestamptz,primary key(draft_id,attempt),
 check((outcome<>'HOLD')=(evidence is not null)),check(outcome='HOLD' or retry_after is null)
);
create trigger immutable before update or delete on private.oddsmaker_producer_drafts for each row execute function private.oddsmaker_intake_immutable();
create trigger immutable before update or delete on private.oddsmaker_producer_draft_outcomes for each row execute function private.oddsmaker_intake_immutable();
create trigger no_erase before truncate on private.oddsmaker_producer_drafts for each statement execute function private.oddsmaker_intake_immutable();
create trigger no_erase before truncate on private.oddsmaker_producer_draft_outcomes for each statement execute function private.oddsmaker_intake_immutable();
revoke all on private.oddsmaker_producer_drafts,private.oddsmaker_producer_draft_outcomes from public,anon,authenticated,service_role,vq_oddsmaker_intake_producer,vq_oddsmaker_intake_reader,vq_oddsmaker_intake_auditor,vq_oddsmaker_nfl_verifier,vq_oddsmaker_verifier;
-- SQL canonical digest is intentionally different from the JS signed proposal digest.
create function private.oddsmaker_raw_digest(v bigint,k text,p jsonb,h jsonb,ex timestamptz) returns text language sql immutable set search_path='' as $$
select encode(sha256(convert_to(jsonb_build_array('oddsmaker-raw-draft/sql-v2',v,k,p,h,extract(epoch from ex))::text,'UTF8')),'hex')
$$;
create function private.oddsmaker_admit_raw_proposal(k text,p jsonb,h jsonb,ex timestamptz) returns text
language plpgsql security definer set search_path='' as $$
declare pol private.oddsmaker_intake_policy; digest text; existing private.oddsmaker_producer_drafts;
begin
 select * into pol from private.oddsmaker_intake_policy where singleton for share;
 if not found then raise exception 'ODDSMAKER_INTAKE_POLICY_MISSING';end if;
 if pol.mode='OFF' then return 'OFF';end if;
 if pol.mode not in ('SHADOW','ENFORCE') then raise exception 'ODDSMAKER_RAW_MODE_INVALID';end if;
 if k not in ('candidate_releases','nba_research_legs','official_picks') or jsonb_typeof(p) is distinct from 'object' or h is null or ex is null
 or octet_length(p::text)>150000 or octet_length(h::text)>100000
 or (k='candidate_releases' and (jsonb_typeof(p->'candidates') is distinct from 'array' or jsonb_array_length(p->'candidates') not between 1 and 32 or p->>'publication_key' is null))
 then raise exception 'ODDSMAKER_RAW_DRAFT_INVALID';end if;
 digest:=private.oddsmaker_raw_digest(pol.version,k,p,h,ex);
 perform pg_advisory_xact_lock(hashtextextended('oddsmaker-raw:'||digest,0));
 select * into existing from private.oddsmaker_producer_drafts where draft_id=digest;
 if found then
  if existing.payload is distinct from p or existing.producer_hints is distinct from h or existing.kind is distinct from k or existing.expires_at is distinct from ex then raise exception 'ODDSMAKER_RAW_DRAFT_COLLISION';end if;
  return digest;
 end if;
 insert into private.oddsmaker_producer_drafts(draft_id,kind,payload,producer_hints,canonical_hash,policy_version,expires_at) values(digest,k,p,h,digest,pol.version,ex);
 return digest;
end $$;
create function private.oddsmaker_admit_raw_draft(p jsonb,h jsonb) returns text language sql security definer set search_path='' as $$
select private.oddsmaker_admit_raw_proposal('candidate_releases',p,h,(p->>'expires_at')::timestamptz)
$$;
-- Restricted producer receipt returns only the exact row it just admitted (or none while OFF).
create function private.oddsmaker_submit_raw_draft(p jsonb,h jsonb) returns setof private.oddsmaker_producer_drafts language plpgsql security definer set search_path='' as $$
declare id text;
begin id:=private.oddsmaker_admit_raw_draft(p,h);if id='OFF' then return;end if;
return query select d.* from private.oddsmaker_producer_drafts d where d.draft_id=id;
end $$;
-- Read unresolved by server admission sequence; no high-watermark skip. A transient
-- outcome is append-only and due for a bounded explicit next attempt, never erased.
create function private.oddsmaker_read_unresolved_drafts(max_rows integer) returns setof private.oddsmaker_producer_drafts
language plpgsql security definer set search_path='' as $$
begin
 if max_rows is null or max_rows not between 1 and 100 then raise exception 'ODDSMAKER_READER_RANGE';end if;
 return query select d.* from private.oddsmaker_producer_drafts d
 left join lateral(select a.attempt,a.retry_after from private.oddsmaker_producer_draft_outcomes a where a.draft_id=d.draft_id order by a.attempt desc limit 1) last on true
 where last.attempt is null or (last.attempt<3 and last.retry_after is not null and (last.retry_after<=clock_timestamp() or d.expires_at<=clock_timestamp()))
 order by d.admission_seq limit max_rows;
end $$;
create function private.oddsmaker_raw_next_attempt(d_id text) returns integer language sql security definer set search_path='' as $$
select coalesce(max(attempt),0)+1 from private.oddsmaker_producer_draft_outcomes where draft_id=d_id
$$;
-- Verifier role is independently administered; SQL still does not implement Ed25519,
-- but rejects an unbound/empty outcome and validates signed exact identity schema.
create function private.oddsmaker_validate_raw_positive(d private.oddsmaker_producer_drafts,pol private.oddsmaker_intake_policy,o text,e jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare pr jsonb; b jsonb; dec jsonb; receipt jsonb; src jsonb; idx integer; n integer; support integer:=0; market_same boolean:=false; cls text; signer_ok boolean;
begin
 if e->>'sqlHash' is distinct from d.canonical_hash or coalesce(e->>'jsHash','')!~'^[a-f0-9]{64}$' or coalesce(e->>'pendingHash','')!~'^[a-f0-9]{64}$'
 or e->>'execution' is distinct from pol.raw_execution_scope or e->>'mode' is distinct from pol.mode or e->>'policyVersion' is distinct from pol.version::text or d.policy_version<>pol.version
 or (e#>>'{pending,submittedAt}')::timestamptz is distinct from date_trunc('milliseconds',d.admitted_at)
 or e#>>'{pending,id}' is distinct from d.draft_id or e#>>'{pending,kind}' is distinct from d.kind
 or e#>>'{pending,publisher}' is distinct from pol.publisher_principal or e#>'{pending,payload}' is distinct from d.payload
 or jsonb_typeof(e#>'{pending,picks}') is distinct from 'array' or jsonb_typeof(e->'pickFingerprints') is distinct from 'array'
 or jsonb_typeof(e->'proofs') is distinct from 'array' or jsonb_typeof(e->'decisionReceipts') is distinct from 'array' or d.kind='official_picks'
 then raise exception 'ODDSMAKER_RAW_POSITIVE_SCOPE';end if;
 n:=case when d.kind='candidate_releases' then jsonb_array_length(d.payload->'candidates') else 1 end;
 if n<1 or jsonb_array_length(e->'proofs')<>n or jsonb_array_length(e->'decisionReceipts')<>n or jsonb_array_length(e->'pickFingerprints')<>n or jsonb_array_length(e#>'{pending,picks}')<>n
 or (select count(distinct x->>'receiptId') from jsonb_array_elements(e->'proofs') x)<>n then raise exception 'ODDSMAKER_RAW_POSITIVE_INVENTORY';end if;
 for pr,idx in select value,(ordinality-1)::int from jsonb_array_elements(e->'proofs') with ordinality loop
 if octet_length(decode(pr->>'signature','base64')) is distinct from 64 or coalesce(pr->>'keyFingerprint','')!~'^[a-f0-9]{64}$'
 or pr->>'effectiveExpiresAt' is null or (pr->>'effectiveExpiresAt')::timestamptz<=clock_timestamp() then raise exception 'ODDSMAKER_RAW_POSITIVE_SIGNATURE';end if;
 b:=convert_from(decode(pr->>'signedBytes','base64'),'UTF8')::jsonb;
 dec:=e->'decisionReceipts'->idx;
 if dec->>'receiptId' is distinct from pr->>'receiptId' or octet_length(decode(dec->>'signature','base64')) is distinct from 64 then raise exception 'ODDSMAKER_RAW_DECISION_RECEIPT';end if;
 receipt:=convert_from(decode(dec->>'signedBytes','base64'),'UTF8')::jsonb;
 if receipt->>0 is distinct from 'oddsmaker-receipt/v1' or receipt->>1 is distinct from pr->>'receiptId'
 or receipt->>2 is distinct from b->>2 or receipt->>3 is distinct from b->>3 or receipt->>4 is distinct from b->>4 or receipt->>5 is distinct from b->>5
 or coalesce(trim(receipt->>6),'')='' or jsonb_typeof(receipt->7) is distinct from 'array'
 or to_timestamp((receipt->>9)::double precision/1000)<=clock_timestamp() or receipt->>9 is null
 then raise exception 'ODDSMAKER_RAW_DECISION_RECEIPT';end if;
 if b->>0 is distinct from 'oddsmaker-source-proof/v2' or b->>1 is distinct from e->>'pendingHash' or b->>2 is distinct from (e->'pickFingerprints'->>idx)
 or b->>3 is null or b->>3=pol.publisher_principal or b->>4 is null or b->>10 is distinct from pr->>'receiptId' or b->>8 is distinct from pol.version::text
 or coalesce(b->>5,'') not in ('SUPPORT','HOLD','CHALLENGE') or jsonb_typeof(b->9) is distinct from 'array' or jsonb_array_length(b->9) not between 3 and 32
 or (select count(distinct x->>0) from jsonb_array_elements(b->9) x)<>3 then raise exception 'ODDSMAKER_RAW_POSITIVE_SIGNED_SCOPE';end if;
 if d.kind='candidate_releases' then select exists(select 1 from private.oddsmaker_nfl_keys k where k.key_id=b->>4 and k.principal=b->>3 and k.fingerprint=pr->>'keyFingerprint' and k.revoked_at is null) into signer_ok;
 else select exists(select 1 from private.oddsmaker_nba_keys k where k.key_id=b->>4 and k.principal=b->>3 and k.key_fingerprint=pr->>'keyFingerprint' and k.revoked_at is null) into signer_ok;end if;
 if not signer_ok then raise exception 'ODDSMAKER_RAW_POSITIVE_SIGNER';end if;
 if b->>5='SUPPORT' then support:=support+1;end if;
 for src in select value from jsonb_array_elements(b->9) loop
 if coalesce(src->>2,'')='' or coalesce(src->>3,'')='' or coalesce(src->>6,'')!~'^[a-f0-9]{64}$' or coalesce(src->>7,'')!~'^[a-f0-9]{64}$'
 or (src->>4)::double precision>(src->>5)::double precision or (src->>5)::double precision>(b->>6)::double precision
 then raise exception 'ODDSMAKER_RAW_SOURCE_ORIGINAL_REQUIRED';end if;
 cls:=src->>8;
 if coalesce(cls,'') not in ('SAME_UPSTREAM_RECHECK','INDEPENDENT_SOURCE','SYNTHETIC_FIXTURE') or (pol.raw_execution_scope='REAL' and cls='SYNTHETIC_FIXTURE') then raise exception 'ODDSMAKER_RAW_SOURCE_CLASS';end if;
 if src->>0='MARKET' and cls<>'INDEPENDENT_SOURCE' then market_same:=true;end if;
 end loop;
 end loop;
 if support<1 or support is distinct from (e->>'support')::integer or n-support is distinct from (e->>'held')::integer
 or ((e->>'externalMarketCorroboration')::boolean) is distinct from (not market_same)
 or (o='SHADOW_SUPPORT' and pol.mode<>'SHADOW') or (o='REVIEW_SUPPORT' and pol.mode<>'ENFORCE')
 or (pol.raw_execution_scope='REAL' and market_same and o<>'SHADOW_RECHECK') or (o='SHADOW_RECHECK' and (not market_same or pol.raw_execution_scope<>'REAL'))
 then raise exception 'ODDSMAKER_RAW_POSITIVE_OUTCOME';end if;
end $$;
revoke all on function private.oddsmaker_validate_raw_positive(private.oddsmaker_producer_drafts,private.oddsmaker_intake_policy,text,jsonb) from public,anon,authenticated,service_role,vq_oddsmaker_intake_producer,vq_oddsmaker_intake_reader,vq_oddsmaker_intake_auditor;
create function private.oddsmaker_record_raw_attempt(d_id text,n integer,o text,r text,e jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare prior private.oddsmaker_producer_draft_outcomes; prev private.oddsmaker_producer_draft_outcomes; d private.oddsmaker_producer_drafts; next_at timestamptz; pol private.oddsmaker_intake_policy;
begin
 if n is null or n not between 1 and 3 or o not in ('HOLD','SHADOW_SUPPORT','SHADOW_RECHECK','REVIEW_SUPPORT') or coalesce(trim(r),'')=''
 or (o<>'HOLD' and jsonb_typeof(e) is distinct from 'object') or (o='HOLD' and e is not null) then raise exception 'ODDSMAKER_RAW_OUTCOME_INVALID';end if;
 perform pg_advisory_xact_lock(hashtextextended('oddsmaker-raw-outcome:'||d_id,0));
 select * into prior from private.oddsmaker_producer_draft_outcomes where draft_id=d_id and attempt=n;
 if found then
 if prior.outcome=o and prior.reason=r and prior.evidence is not distinct from e then return 'EXACT_REPLAY';end if;
 raise exception 'ODDSMAKER_RAW_OUTCOME_REWRITE';end if;
 select * into d from private.oddsmaker_producer_drafts where draft_id=d_id for share;
 if not found then raise exception 'ODDSMAKER_RAW_UNKNOWN_DRAFT';end if;
 select * into pol from private.oddsmaker_intake_policy where singleton for share;
 if not found then raise exception 'ODDSMAKER_INTAKE_POLICY_MISSING';end if;
 select * into prev from private.oddsmaker_producer_draft_outcomes where draft_id=d_id order by attempt desc limit 1;
 if n<>coalesce(prev.attempt,0)+1 or (prev.attempt is not null and (prev.retry_after is null or (prev.retry_after>clock_timestamp() and not (o='HOLD' and r='EXPIRED' and d.expires_at<=clock_timestamp())))) then raise exception 'ODDSMAKER_RAW_ATTEMPT_NOT_DUE';end if;
 if o<>'HOLD' and (d.expires_at<=clock_timestamp() or pol.mode not in ('SHADOW','ENFORCE') or pol.version<>d.policy_version) then raise exception 'ODDSMAKER_RAW_EXPIRED_OR_POLICY';end if;
 if o<>'HOLD' then perform private.oddsmaker_validate_raw_positive(d,pol,o,e);end if;
 if o='HOLD' and r in ('TIMEOUT','REVIEWER_UNAVAILABLE','MISSING_SOURCE') and n<3 and pol.mode in ('SHADOW','ENFORCE') and pol.version=d.policy_version and d.expires_at>clock_timestamp()+pol.raw_retry_seconds*interval '1 second' then next_at:=clock_timestamp()+pol.raw_retry_seconds*interval '1 second';end if;
 insert into private.oddsmaker_producer_draft_outcomes(draft_id,attempt,outcome,reason,evidence,retry_after) values(d_id,n,o,r,e,next_at);
 return 'RECORDED';
end $$;
create function private.oddsmaker_record_raw_outcome(d_id text,o text,r text,e jsonb) returns text language sql security definer set search_path='' as $$
select private.oddsmaker_record_raw_attempt(d_id,1,o,r,e)
$$;
create function private.oddsmaker_record_raw_hold(d_id text,r text) returns text language sql security definer set search_path='' as $$
select private.oddsmaker_record_raw_attempt(d_id,1,'HOLD',r,null)
$$;
create function private.oddsmaker_record_raw_hold_attempt(d_id text,n integer,r text) returns text language sql security definer set search_path='' as $$
select private.oddsmaker_record_raw_attempt(d_id,n,'HOLD',r,null)
$$;
-- Explicit least privilege; narrow capture RPCs do not expose writer credentials.
revoke all on function private.oddsmaker_raw_digest(bigint,text,jsonb,jsonb,timestamptz),private.oddsmaker_admit_raw_proposal(text,jsonb,jsonb,timestamptz),private.oddsmaker_admit_raw_draft(jsonb,jsonb),private.oddsmaker_submit_raw_draft(jsonb,jsonb),private.oddsmaker_read_unresolved_drafts(integer),private.oddsmaker_raw_next_attempt(text),private.oddsmaker_record_raw_attempt(text,integer,text,text,jsonb),private.oddsmaker_record_raw_outcome(text,text,text,jsonb),private.oddsmaker_record_raw_hold(text,text),private.oddsmaker_record_raw_hold_attempt(text,integer,text) from public,anon,authenticated,service_role,vq_oddsmaker_intake_producer,vq_oddsmaker_intake_reader,vq_oddsmaker_intake_auditor,vq_oddsmaker_nfl_verifier,vq_oddsmaker_verifier;
grant execute on function private.oddsmaker_admit_raw_draft(jsonb,jsonb),private.oddsmaker_submit_raw_draft(jsonb,jsonb) to vq_oddsmaker_intake_producer;
grant execute on function private.oddsmaker_read_unresolved_drafts(integer),private.oddsmaker_raw_next_attempt(text),private.oddsmaker_raw_digest(bigint,text,jsonb,jsonb,timestamptz) to vq_oddsmaker_intake_reader;
grant execute on function private.oddsmaker_record_raw_attempt(text,integer,text,text,jsonb),private.oddsmaker_record_raw_outcome(text,text,text,jsonb) to vq_oddsmaker_nfl_verifier,vq_oddsmaker_verifier;
grant execute on function private.oddsmaker_record_raw_hold(text,text),private.oddsmaker_record_raw_hold_attempt(text,integer,text) to vq_oddsmaker_intake_auditor;
commit;

-- Review-only raw proposal to independently re-reviewed actual permit linkage.
begin;
-- A current ENFORCE receipt only; historical SHADOW evidence never authorizes publication.
create function private.oddsmaker_current_raw_review(raw private.oddsmaker_producer_drafts,pol private.oddsmaker_intake_policy,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e jsonb; pr jsonb;
begin
 if raw.draft_id is null or pol.mode<>'ENFORCE' or raw.policy_version<>pol.version or raw.expires_at<=clock_timestamp() then raise exception 'ODDSMAKER_RAW_PENDING_NOT_RECONCILED';end if;
 select a.evidence into e from private.oddsmaker_producer_draft_outcomes a where a.draft_id=raw.draft_id and a.outcome='REVIEW_SUPPORT' order by a.attempt desc limit 1;
 if not found or e->>'execution' is distinct from pol.raw_execution_scope or e->>'mode' is distinct from 'ENFORCE'
 or e->>'policyVersion' is distinct from pol.version::text
 or e->>'pendingHash' is distinct from p->>'pendingHash' or e->'pickFingerprints' is distinct from p->'pickFingerprints'
 or e#>'{pending,picks}' is distinct from p->'fullPicks' or e#>'{pending,payload}' is distinct from p->'payload'
 or e#>>'{pending,id}' is distinct from p->>'id' or e#>>'{pending,kind}' is distinct from p->>'kind'
 or e#>>'{pending,publisher}' is distinct from p->>'publisher'
 or (e#>>'{pending,submittedAt}')::timestamptz is distinct from (p->>'submittedAt')::timestamptz
 or (p->>'submittedAt')::timestamptz is distinct from date_trunc('milliseconds',raw.admitted_at)
 then raise exception 'ODDSMAKER_RAW_PENDING_NOT_RECONCILED';end if;
 perform private.oddsmaker_validate_raw_positive(raw,pol,'REVIEW_SUPPORT',e);
 return e;
end $$;
revoke all on function private.oddsmaker_current_raw_review(private.oddsmaker_producer_drafts,private.oddsmaker_intake_policy,jsonb) from public,anon,authenticated,service_role,vq_oddsmaker_intake_producer,vq_oddsmaker_intake_reader,vq_oddsmaker_intake_auditor,vq_oddsmaker_verifier,vq_oddsmaker_nfl_verifier;
alter table private.oddsmaker_pending add column raw_draft_id text unique references private.oddsmaker_producer_drafts(draft_id);
create or replace function private.oddsmaker_submit_pending(p jsonb) returns text language plpgsql security definer set search_path='' as $$
declare pol private.oddsmaker_intake_policy; prior private.oddsmaker_pending; raw private.oddsmaker_producer_drafts; fp text[]; ts timestamptz;
begin
 select * into pol from private.oddsmaker_intake_policy where singleton for share;
 if not found then raise exception 'ODDSMAKER_INTAKE_POLICY_MISSING'; end if;
 if pol.mode='OFF' then return 'OFF'; end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'ODDSMAKER_UNSAFE_SNAPSHOT';end if;
 if p->>'kind' is null or p->>'kind' not in ('nba_research_legs','candidate_releases','official_picks')
 or p->>'id' is null or trim(p->>'id')='' or p->>'publisher' is distinct from pol.publisher_principal
 or p->>'pendingHash' is null or p->>'pendingHash'!~'^[a-f0-9]{64}$'
 or jsonb_typeof(p->'fullPicks') is distinct from 'array' or jsonb_array_length(p->'fullPicks')<>jsonb_array_length(p->'pickFingerprints') or p->'payload' is null or jsonb_typeof(p->'pickFingerprints') is distinct from 'array' then raise exception 'ODDSMAKER_PENDING_INVALID';end if;
 select array_agg(value order by ordinality) into fp from jsonb_array_elements_text(p->'pickFingerprints') with ordinality;
 if fp is null or cardinality(fp) not between 1 and 32 or exists(select 1 from unnest(fp) f where f!~'^[a-f0-9]{64}$') or cardinality(fp)<>(select count(distinct f) from unnest(fp) f)
 then raise exception 'ODDSMAKER_PENDING_INVENTORY';end if;
 ts:=(p->>'submittedAt')::timestamptz;
 if ts is null or ts>clock_timestamp() then raise exception 'ODDSMAKER_PENDING_TIME'; end if;
 if pol.mode='ENFORCE' then
  select * into raw from private.oddsmaker_producer_drafts where draft_id=p->>'rawDraftId' for share;
  if not found or raw.draft_id is distinct from p->>'id' or raw.kind is distinct from p->>'kind' or raw.kind='official_picks'
  or raw.payload is distinct from p->'payload'
  then raise exception 'ODDSMAKER_RAW_PENDING_NOT_RECONCILED';end if;
  perform private.oddsmaker_current_raw_review(raw,pol,p);
 end if;
 perform pg_advisory_xact_lock(hashtextextended('oddsmaker-intake:'||(p->>'id'),0));
 select * into prior from private.oddsmaker_pending where id=p->>'id';
 if found then
 if prior.kind=p->>'kind' and prior.pending_hash=p->>'pendingHash' and prior.payload=p->'payload' and prior.pick_fingerprints=fp and prior.full_picks=p->'fullPicks' and prior.raw_draft_id is not distinct from raw.draft_id and prior.submitted_at=ts and prior.submitted_by=p->>'publisher' and prior.policy_version=pol.version then return 'EXACT_REPLAY';end if;
 raise exception 'ODDSMAKER_PENDING_REWRITE';end if;
 insert into private.oddsmaker_pending(id,kind,pending_hash,payload,pick_fingerprints,submitted_at,submitted_by,policy_version,full_picks,raw_draft_id) values(p->>'id',p->>'kind',p->>'pendingHash',p->'payload',fp,ts,p->>'publisher',pol.version,p->'fullPicks',raw.draft_id);
 return 'QUEUED';
end $$;

create function private.oddsmaker_require_raw_pending() returns trigger language plpgsql security definer set search_path='' as $$
declare p private.oddsmaker_pending; raw private.oddsmaker_producer_drafts; pol private.oddsmaker_intake_policy; e jsonb; actual_proofs jsonb; actual_receipts jsonb; expected_receipt jsonb; actual_receipt jsonb; idx integer;
begin
 select * into p from private.oddsmaker_pending where id=new.pending_id for share;
 select * into raw from private.oddsmaker_producer_drafts where draft_id=p.raw_draft_id for share;
 if not found or raw.draft_id is distinct from p.id or raw.kind is distinct from p.kind or raw.kind='official_picks' or raw.payload is distinct from p.payload
 then raise exception 'ODDSMAKER_RAW_PENDING_NOT_RECONCILED';end if;
 select * into pol from private.oddsmaker_intake_policy where singleton for share;
 if not found or p.policy_version<>pol.version or new.policy is distinct from to_jsonb(pol) then raise exception 'ODDSMAKER_RAW_PENDING_NOT_RECONCILED';end if;
 e:=private.oddsmaker_current_raw_review(raw,pol,jsonb_build_object('id',p.id,'kind',p.kind,'publisher',p.submitted_by,'submittedAt',p.submitted_at,'payload',p.payload,'pendingHash',p.pending_hash,'fullPicks',p.full_picks,'pickFingerprints',to_jsonb(p.pick_fingerprints)));
 actual_proofs:=case when p.kind='nba_research_legs' then jsonb_build_array(new.proof) else new.proof end;
 if actual_proofs is distinct from e->'proofs' then raise exception 'ODDSMAKER_RAW_REVIEW_PROOF_MISMATCH';end if;
 -- Compare exact decision receipt bytes and signature, not just source proof or receipt ID.
 if p.kind='nba_research_legs' then
  select jsonb_build_array(jsonb_build_object('receiptId',r.receipt_id,'signedBytes',encode(r.signed_receipt,'base64'),'signature',encode(r.signature,'base64'))) into actual_receipts from private.oddsmaker_nba_permits r where r.receipt_id=new.nba_receipt_id;
 else
  select jsonb_agg(jsonb_build_object('receiptId',r.receipt_id,'signedBytes',r.signed_bytes,'signature',r.signature) order by r.original_index) into actual_receipts from private.oddsmaker_nfl_receipts r where r.review_id=new.nfl_review_id;
 end if;
 if jsonb_array_length(actual_receipts) is distinct from jsonb_array_length(e->'decisionReceipts') then raise exception 'ODDSMAKER_RAW_DECISION_RECEIPT_MISMATCH';end if;
 for expected_receipt,idx in select value,(ordinality-1)::int from jsonb_array_elements(e->'decisionReceipts') with ordinality loop
  actual_receipt:=actual_receipts->idx;
  if expected_receipt->>'receiptId' is distinct from actual_receipt->>'receiptId'
   or decode(expected_receipt->>'signedBytes','base64') is distinct from decode(actual_receipt->>'signedBytes','base64')
   or decode(expected_receipt->>'signature','base64') is distinct from decode(actual_receipt->>'signature','base64')
   then raise exception 'ODDSMAKER_RAW_DECISION_RECEIPT_MISMATCH';end if;
 end loop;
 if new.effective_expires_at>raw.expires_at then raise exception 'ODDSMAKER_RAW_REVIEW_EXPIRES';end if;
 return new;
end $$;
revoke all on function private.oddsmaker_require_raw_pending() from public,anon,authenticated,service_role;
create trigger raw_pending_required before insert on private.oddsmaker_intake_links for each row execute function private.oddsmaker_require_raw_pending();
commit;

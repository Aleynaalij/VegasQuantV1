-- Disposable connection only. Prerequisites: all three reviewed offline SQL scripts.
begin;
-- Retain original complete candidate versions and exact source proof, not caller-selected hashes only.
alter table private.oddsmaker_pending add column full_picks jsonb, add column admission_seq bigint generated always as identity unique, add column admitted_at timestamptz not null default clock_timestamp();
create table private.oddsmaker_intake_links(
 pending_id text primary key references private.oddsmaker_pending,
 kind text not null check(kind in ('nba_research_legs','candidate_releases','official_picks')),
 nfl_review_id text unique references private.oddsmaker_nfl_reviews,
 nba_receipt_id text unique references private.oddsmaker_nba_permits,
 proof jsonb not null, effective_expires_at timestamptz not null, policy jsonb not null,
 created_at timestamptz not null default clock_timestamp(),
 check(num_nonnulls(nfl_review_id,nba_receipt_id)=1)
);
create trigger immutable before update or delete on private.oddsmaker_intake_links for each row execute function private.oddsmaker_intake_immutable();
create trigger no_erase before truncate on private.oddsmaker_intake_links for each statement execute function private.oddsmaker_intake_immutable();
revoke all on private.oddsmaker_intake_links from public,anon,authenticated,service_role,vq_oddsmaker_intake_producer,vq_oddsmaker_intake_reader,vq_oddsmaker_intake_auditor,vq_oddsmaker_verifier,vq_oddsmaker_nfl_verifier;
create or replace function private.oddsmaker_submit_pending(p jsonb) returns text language plpgsql security definer set search_path='' as $$
declare pol private.oddsmaker_intake_policy; prior private.oddsmaker_pending; fp text[]; ts timestamptz;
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
 perform pg_advisory_xact_lock(hashtextextended('oddsmaker-intake:'||(p->>'id'),0));
 select * into prior from private.oddsmaker_pending where id=p->>'id';
 if found then
 if prior.kind=p->>'kind' and prior.pending_hash=p->>'pendingHash' and prior.payload=p->'payload' and prior.pick_fingerprints=fp and prior.full_picks=p->'fullPicks' and prior.submitted_at=ts and prior.submitted_by=p->>'publisher' and prior.policy_version=pol.version then return 'EXACT_REPLAY';end if;
 raise exception 'ODDSMAKER_PENDING_REWRITE';end if;
 insert into private.oddsmaker_pending(id,kind,pending_hash,payload,pick_fingerprints,submitted_at,submitted_by,policy_version,full_picks) values(p->>'id',p->>'kind',p->>'pendingHash',p->'payload',fp,ts,p->>'publisher',pol.version,p->'fullPicks');
 return 'QUEUED';
end $$;
alter table private.oddsmaker_intake_policy add column market_max_seconds integer not null default 900 check(market_max_seconds>0),add column availability_max_seconds integer not null default 900 check(availability_max_seconds>0),add column matchup_max_seconds integer not null default 86400 check(matchup_max_seconds>0);
-- Policy rollback must be a new, monotonic version so old linked permits never revive.
create function private.oddsmaker_intake_policy_transition() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op<>'UPDATE' or new.version<=old.version then raise exception 'ODDSMAKER_INTAKE_POLICY_VERSION';end if;return new;
end $$;
create trigger monotonic before update or delete on private.oddsmaker_intake_policy for each row execute function private.oddsmaker_intake_policy_transition();
create trigger no_erase before truncate on private.oddsmaker_intake_policy for each statement execute function private.oddsmaker_intake_immutable();
revoke all on function private.oddsmaker_intake_policy_transition() from public,anon,authenticated,service_role;
-- Bounded cursor. Existing reader is revoked from reviewer so progress does not repeat oldest rows.
revoke execute on function private.oddsmaker_read_pending(integer) from vq_oddsmaker_intake_reader;
create function private.oddsmaker_read_pending_after(max_rows integer,after_at timestamptz,after_id text) returns setof private.oddsmaker_pending
language plpgsql security definer set search_path='' as $$
begin
 if max_rows is null or max_rows not between 1 and 100 or ((after_at is null)<>(after_id is null)) then raise exception 'ODDSMAKER_READER_RANGE'; end if;
 return query select p.* from private.oddsmaker_pending p
 where (after_at is null or (p.submitted_at,p.id)>(after_at,after_id))
 order by p.submitted_at,p.id limit max_rows;
end $$;
revoke all on function private.oddsmaker_read_pending_after(integer,timestamptz,text) from public,anon,authenticated,service_role;
-- Historic caller timestamp cursor is no longer authorized for reviewer use.
-- Always reconcile unresolved state by server-assigned admission sequence. This
-- deliberately avoids high-watermark gaps from concurrent commit order or backdated input.
revoke execute on function private.oddsmaker_read_pending_after(integer,timestamptz,text) from vq_oddsmaker_intake_reader;
create function private.oddsmaker_read_unresolved_pending(max_rows integer) returns setof private.oddsmaker_pending
language plpgsql security definer set search_path='' as $$
begin
 if max_rows is null or max_rows not between 1 and 100 then raise exception 'ODDSMAKER_READER_RANGE';end if;
 return query select p.* from private.oddsmaker_pending p
 where not exists(select 1 from private.oddsmaker_intake_links l where l.pending_id=p.id)
 and not exists(select 1 from private.oddsmaker_intake_audit a where a.pending_id=p.id)
 order by p.admission_seq limit max_rows;
end $$;
revoke all on function private.oddsmaker_read_unresolved_pending(integer) from public,anon,authenticated,service_role;
grant execute on function private.oddsmaker_read_unresolved_pending(integer) to vq_oddsmaker_intake_reader;
-- Registry caller is the independent verifier; no in-DB Ed25519 implementation.
-- Preserve exact signed source proof bytes, receipt ID, expiry and key fingerprint.
create function private.oddsmaker_confirm_source_proof(proof jsonb,pending private.oddsmaker_pending,pol private.oddsmaker_intake_policy,receipt_id text,version text,principal text,key_id text,key_fp text,verdict text) returns timestamptz
language plpgsql security definer set search_path='' as $$
declare b jsonb; e jsonb; exp timestamptz; reviewed timestamptz; observed timestamptz; retrieved timestamptz; lim integer; pick jsonb; pos integer;
begin
 pos:=array_position(pending.pick_fingerprints,version);pick:=pending.full_picks->(pos-1);
 if pos is null or jsonb_typeof(pick) is distinct from 'object' then raise exception 'ODDSMAKER_LINEAGE_PICK_MISSING';end if;
 if proof->>'receiptId' is distinct from receipt_id or proof->>'keyFingerprint' is distinct from key_fp
 or octet_length(decode(proof->>'signature','base64')) is distinct from 64 then raise exception 'ODDSMAKER_LINEAGE_SIGNATURE';end if;
 b:=convert_from(decode(proof->>'signedBytes','base64'),'UTF8')::jsonb;
 if b->>0 is distinct from 'oddsmaker-source-proof/v2' or b->>10 is distinct from receipt_id or b->>1 is distinct from pending.pending_hash
 or b->>2 is distinct from version or b->>3 is distinct from principal or b->>4 is distinct from key_id
 or b->>5 is distinct from verdict or b->>8 is distinct from pol.version::text
 then raise exception 'ODDSMAKER_LINEAGE_SCOPE';end if;
 reviewed:=to_timestamp((b->>6)::double precision/1000);exp:=to_timestamp((b->>7)::double precision/1000);
 if reviewed is null or reviewed<pending.submitted_at or reviewed>clock_timestamp() or exp is null or exp<=clock_timestamp()
 or jsonb_typeof(b->9) is distinct from 'array' or jsonb_array_length(b->9) not between 3 and 32
 or (select count(distinct x->>0) from jsonb_array_elements(b->9) x)<>3 then raise exception 'ODDSMAKER_LINEAGE_TIME';end if;
 for e in select value from jsonb_array_elements(b->9) loop
 lim:=case e->>0 when 'MARKET' then pol.market_max_seconds when 'AVAILABILITY' then pol.availability_max_seconds when 'MATCHUP' then pol.matchup_max_seconds end;
 observed:=to_timestamp((e->>4)::double precision/1000);retrieved:=to_timestamp((e->>5)::double precision/1000);
 if lim is null or observed is null or retrieved is null or observed>retrieved or retrieved>reviewed or (e->>0='MARKET' and observed<(pick->>'quoteObservedAt')::timestamptz) or (e->>0='AVAILABILITY' and observed<(pick->>'availabilityVerifiedAt')::timestamptz) or coalesce(e->>6,'')!~'^[a-f0-9]{64}$' or coalesce(e->>7,'')!~'^[a-f0-9]{64}$' then raise exception 'ODDSMAKER_LINEAGE_SOURCE';end if;
 exp:=least(exp,observed+lim*interval '1 second');
 end loop;
 if proof->>'effectiveExpiresAt' is null then raise exception 'ODDSMAKER_LINEAGE_EXPIRED';end if;
 exp:=least(exp,(proof->>'effectiveExpiresAt')::timestamptz);
 if exp is null or exp<=clock_timestamp() then raise exception 'ODDSMAKER_LINEAGE_EXPIRED';end if;
 return exp;
end $$;
revoke all on function private.oddsmaker_confirm_source_proof(jsonb,private.oddsmaker_pending,private.oddsmaker_intake_policy,text,text,text,text,text,text) from public,anon,authenticated,service_role;
create function private.oddsmaker_link_nfl_pending(p_id text,p_review text,proofs jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare pending private.oddsmaker_pending; pol private.oddsmaker_intake_policy; r private.oddsmaker_nfl_reviews; rec private.oddsmaker_nfl_receipts; proof jsonb; expires timestamptz; n integer:=0;
begin
 select * into pol from private.oddsmaker_intake_policy where singleton for share;
 if not found or pol.mode<>'ENFORCE' then raise exception 'ODDSMAKER_LINK_NOT_ENABLED';end if;
 select * into pending from private.oddsmaker_pending where id=p_id for share;
 if not found or pending.policy_version<>pol.version or jsonb_typeof(pending.full_picks) is distinct from 'array' or jsonb_array_length(pending.full_picks)<>cardinality(pending.pick_fingerprints) then raise exception 'ODDSMAKER_PENDING_NOT_CURRENT';end if;
 select * into r from private.oddsmaker_nfl_reviews where review_id=p_review for share;
 if not found or r.outcome<>'READY' or pending.kind<>r.kind or pending.payload is distinct from r.original or r.expires_at<=clock_timestamp()
 or jsonb_typeof(proofs) is distinct from 'array' or jsonb_array_length(r.inventory)<>cardinality(pending.pick_fingerprints) then raise exception 'ODDSMAKER_LINK_ORIGINAL';end if;
 expires:=r.expires_at;
 for rec in select q.* from private.oddsmaker_nfl_receipts q where q.review_id=p_review order by original_index loop
  select value into strict proof from jsonb_array_elements(proofs) where value->>'receiptId'=rec.receipt_id;
  if pending.pick_fingerprints[rec.original_index+1] is distinct from rec.version then raise exception 'ODDSMAKER_LINK_FINGERPRINT';end if;
  expires:=least(expires,rec.effective_expires_at,private.oddsmaker_confirm_source_proof(proof,pending,pol,rec.receipt_id,rec.version,rec.principal,rec.key_id,rec.key_fingerprint,rec.disposition));
  n:=n+1;
 end loop;
 if n<>jsonb_array_length(proofs) or n=0 then raise exception 'ODDSMAKER_LINK_INVENTORY';end if;
 insert into private.oddsmaker_intake_links(pending_id,kind,nfl_review_id,proof,effective_expires_at,policy) values(p_id,pending.kind,p_review,proofs,expires,to_jsonb(pol));
 return 'LINKED';
end $$;
create function private.oddsmaker_link_nba_pending(p_id text,p_receipt text,proof jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare pending private.oddsmaker_pending; pol private.oddsmaker_intake_policy; p private.oddsmaker_nba_permits; expires timestamptz;
begin
 select * into pol from private.oddsmaker_intake_policy where singleton for share;
 if not found or pol.mode<>'ENFORCE' then raise exception 'ODDSMAKER_LINK_NOT_ENABLED';end if;
 select * into pending from private.oddsmaker_pending where id=p_id for share;
 if not found or pending.policy_version<>pol.version or pending.kind<>'nba_research_legs'
 or cardinality(pending.pick_fingerprints)<>1 or jsonb_typeof(pending.full_picks) is distinct from 'array' or jsonb_array_length(pending.full_picks)<>1 then raise exception 'ODDSMAKER_PENDING_NOT_CURRENT';end if;
 select * into p from private.oddsmaker_nba_permits where receipt_id=p_receipt for share;
 if not found or p.effective_expires_at<=clock_timestamp() or pending.payload is distinct from p.rpc_payload
 or pending.pick_fingerprints[1] is distinct from p.candidate_fingerprint then raise exception 'ODDSMAKER_LINK_ORIGINAL';end if;
 expires:=least(p.effective_expires_at,private.oddsmaker_confirm_source_proof(proof,pending,pol,p.receipt_id,p.candidate_fingerprint,p.reviewer_principal,p.key_id,p.attested_key_fingerprint,'SUPPORT'));
 insert into private.oddsmaker_intake_links(pending_id,kind,nba_receipt_id,proof,effective_expires_at,policy) values(p_id,pending.kind,p_receipt,proof,expires,to_jsonb(pol));
 return 'LINKED';
end $$;
revoke all on function private.oddsmaker_link_nfl_pending(text,text,jsonb),private.oddsmaker_link_nba_pending(text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function private.oddsmaker_link_nfl_pending(text,text,jsonb) to vq_oddsmaker_nfl_verifier;
grant execute on function private.oddsmaker_link_nba_pending(text,text,jsonb) to vq_oddsmaker_verifier;
-- Runs only after original receipt consumption but before legacy derived effects.
create function private.oddsmaker_bound_writer() returns trigger language plpgsql security definer set search_path='' as $$
declare pol private.oddsmaker_intake_policy; link private.oddsmaker_intake_links; receipt text; review text; scoped boolean:=false;
begin
 select * into pol from private.oddsmaker_intake_policy where singleton for share;
 if not found then raise exception 'ODDSMAKER_INTAKE_POLICY_MISSING';end if;
 if tg_table_name='nba_research_legs' then
 scoped:=true;
 select receipt_id into receipt from private.oddsmaker_nba_consumption where publication_id=new.id;
 if not found then
  if pol.mode='ENFORCE' then raise exception 'ODDSMAKER_BOUND_GATE_NOT_ENFORCING';end if;return new;end if;
 select * into link from private.oddsmaker_intake_links where nba_receipt_id=receipt for share;
 else
 if tg_table_name='candidate_releases' then
 select exists(select 1 from jsonb_array_elements(new.candidates) c join public.games g on g.id=coalesce(nullif(c->>'game_id','')::uuid,(select game_id from public.challenge_stages where id=new.stage_id)) where upper(g.sport)='NFL') into scoped;
 select review_id into review from private.oddsmaker_nfl_publications where candidate_id=new.id;
 else select exists(select 1 from public.games where id=new.game_id and upper(sport)='NFL') into scoped;select review_id into review from private.oddsmaker_nfl_publications where official_id=new.id;end if;
 if not found then
  if pol.mode='ENFORCE' and scoped then raise exception 'ODDSMAKER_BOUND_GATE_NOT_ENFORCING';end if;return new;end if;
 select * into link from private.oddsmaker_intake_links where nfl_review_id=review for share;
 end if;
 if link.pending_id is null then raise exception 'ODDSMAKER_PENDING_LINK_MISSING';end if;
 if pol.mode<>'ENFORCE' or link.policy is distinct from to_jsonb(pol) or link.effective_expires_at<=clock_timestamp() then raise exception 'ODDSMAKER_PENDING_LINK_STALE';end if;
 return new;
end $$;
revoke all on function private.oddsmaker_bound_writer() from public,anon,authenticated,service_role;
create trigger a01_oddsmaker_bound_writer after insert on public.candidate_releases for each row execute function private.oddsmaker_bound_writer();
create trigger a01_oddsmaker_bound_writer after insert on public.official_picks for each row execute function private.oddsmaker_bound_writer();
create trigger z01_oddsmaker_bound_writer after insert on public.nba_research_legs for each row execute function private.oddsmaker_bound_writer();
commit;